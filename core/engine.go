package main

import (
	"context"
	"crypto/tls"
	"encoding/binary"
	"io"
	"math/rand"
	"net"
	"net/http"
	"sync"
	"sync/atomic"
	"time"

	"github.com/xjasonlyu/tun2socks/v2/core"
	"github.com/xjasonlyu/tun2socks/v2/core/adapter"
	"github.com/xjasonlyu/tun2socks/v2/core/device"
	"github.com/xjasonlyu/tun2socks/v2/core/option"
	"gvisor.dev/gvisor/pkg/tcpip/stack"
)

// ───────── stats ─────────

type statsT struct {
	up, down, active, dnsQ, fails atomic.Int64
}

var stats statsT

func (s *statsT) snapshot() (int64, int64, int64) { return s.up.Load(), s.down.Load(), s.active.Load() }

// ───────── warm session pool ─────────
// Each upstream TCP stream needs its own tunnel session. Keeping a few sessions already
// TLS-connected and handshaken means a new connection costs one CONNECT frame instead of
// TCP + TLS + WebSocket + key exchange.

type pooled struct {
	s  *Session
	at time.Time
}

type Pool struct {
	d       *Dialer
	size    int
	mu      sync.Mutex
	idle    []pooled
	filling atomic.Int32
	closed  atomic.Bool
	kick    chan struct{}
}

const poolMaxAge = 40 * time.Second

func NewPool(d *Dialer, size int) *Pool {
	return &Pool{d: d, size: size, kick: make(chan struct{}, 1)}
}

func (p *Pool) Len() int { p.mu.Lock(); defer p.mu.Unlock(); return len(p.idle) }

func (p *Pool) Put(s *Session) {
	p.mu.Lock()
	p.idle = append(p.idle, pooled{s, time.Now()})
	p.mu.Unlock()
}

func (p *Pool) Get(ctx context.Context) (*Session, error) {
	p.mu.Lock()
	for len(p.idle) > 0 {
		e := p.idle[len(p.idle)-1]
		p.idle = p.idle[:len(p.idle)-1]
		if time.Since(e.at) < poolMaxAge {
			p.mu.Unlock()
			p.refill()
			return e.s, nil
		}
		go e.s.Close()
	}
	p.mu.Unlock()
	p.refill()
	return p.d.Open(ctx)
}

func (p *Pool) refill() {
	select {
	case p.kick <- struct{}{}:
	default:
	}
}

func (p *Pool) Start() {
	go func() {
		backoff := time.Second
		t := time.NewTicker(10 * time.Second)
		defer t.Stop()
		for !p.closed.Load() {
			select {
			case <-p.kick:
			case <-t.C:
			}
			// drop stale sessions
			p.mu.Lock()
			fresh := p.idle[:0]
			for _, e := range p.idle {
				if time.Since(e.at) < poolMaxAge {
					fresh = append(fresh, e)
				} else {
					go e.s.Close()
				}
			}
			p.idle = fresh
			need := p.size - len(p.idle) - int(p.filling.Load())
			p.mu.Unlock()
			for i := 0; i < need; i++ {
				p.filling.Add(1)
				go func() {
					defer p.filling.Add(-1)
					ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
					s, err := p.d.Open(ctx)
					cancel()
					if err != nil {
						time.Sleep(backoff)
						if backoff < 20*time.Second {
							backoff *= 2
						}
						return
					}
					backoff = time.Second
					if p.closed.Load() {
						s.Close()
						return
					}
					p.Put(s)
				}()
			}
		}
	}()
}

func (p *Pool) Close() {
	p.closed.Store(true)
	p.mu.Lock()
	for _, e := range p.idle {
		e.s.Close()
	}
	p.idle = nil
	p.mu.Unlock()
}

// ───────── engine: gVisor netstack <-> tunnel ─────────

type Engine struct {
	st   *stack.Stack
	dev  interface{ Close() }
	cfg  *Config
	pool *Pool
	dns  *DNS
}

// StartEngineDevice runs the netstack on any link device (fd-based TUN on Android/Linux, wintun on Windows).
func StartEngineDevice(dev device.Device, cfg *Config, pool *Pool) (*Engine, error) {
	var err error
	e := &Engine{dev: dev, cfg: cfg, pool: pool, dns: NewDNS(cfg, pool.d)}
	st, err := core.CreateStack(&core.Config{
		LinkEndpoint:     dev,
		TransportHandler: e,
		Options: []option.Option{
			option.WithTCPSendBufferSize(512 << 10),
			option.WithTCPReceiveBufferSize(512 << 10),
			option.WithTCPModerateReceiveBuffer(true),
		},
	})
	if err != nil {
		dev.Close()
		return nil, err
	}
	e.st = st
	return e, nil
}

func (e *Engine) Close() {
	if e.st != nil {
		e.st.Close()
	}
	e.dev.Close()
}

func (e *Engine) HandleTCP(c adapter.TCPConn) {
	go e.tcp(c)
}

func (e *Engine) tcp(c adapter.TCPConn) {
	defer c.Close()
	id := c.ID()
	host := id.LocalAddress.String()
	port := id.LocalPort
	stats.active.Add(1)
	defer stats.active.Add(-1)

	var st *Stream
	var err error
	for attempt := 0; attempt < 2; attempt++ {
		ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
		var s *Session
		s, err = e.pool.Get(ctx)
		cancel()
		if err != nil {
			continue
		}
		st, err = s.Connect(host, port)
		if err == nil {
			break
		}
		s.Close()
	}
	if err != nil || st == nil {
		stats.fails.Add(1)
		return
	}
	st.onRead = func(n int) { stats.down.Add(int64(n)) }
	st.onWrite = func(n int) { stats.up.Add(int64(n)) }
	defer st.Close()

	done := make(chan struct{}, 2)
	go func() { io.Copy(st, c); done <- struct{}{} }()
	go func() { io.Copy(c, st); done <- struct{}{} }()
	<-done
	select { // let the other direction drain briefly (half-close)
	case <-done:
	case <-time.After(5 * time.Second):
	}
}

func (e *Engine) HandleUDP(c adapter.UDPConn) {
	go e.udp(c)
}

// UDP: DNS (port 53) is answered through DoH; QUIC/other UDP is dropped so apps fall back to TCP.
func (e *Engine) udp(c adapter.UDPConn) {
	defer c.Close()
	if c.ID().LocalPort != 53 {
		return
	}
	buf := make([]byte, 4096)
	for {
		c.SetReadDeadline(time.Now().Add(30 * time.Second))
		n, err := c.Read(buf)
		if err != nil {
			return
		}
		q := append([]byte(nil), buf[:n]...)
		go func() {
			if ans := e.dns.Query(q); ans != nil {
				c.Write(ans)
			}
		}()
	}
}

// ───────── DNS over HTTPS (through the same edge, clean IP and fingerprint) ─────────

type dnsEntry struct {
	ans   []byte
	until time.Time
}

type DNS struct {
	endpoint string
	client   *http.Client
	mu       sync.Mutex
	cache    map[string]dnsEntry
	ipv6     bool
}

func NewDNS(cfg *Config, d *Dialer) *DNS {
	tr := &http.Transport{
		DialTLSContext: func(ctx context.Context, network, addr string) (net.Conn, error) {
			h, _, _ := net.SplitHostPort(addr)
			return d.tlsDial(ctx, h)
		},
		MaxIdleConnsPerHost: 4, IdleConnTimeout: 90 * time.Second,
		TLSClientConfig: &tls.Config{},
	}
	return &DNS{endpoint: cfg.Settings.DoH, client: &http.Client{Transport: tr, Timeout: 8 * time.Second}, cache: map[string]dnsEntry{}, ipv6: cfg.Settings.IPv6}
}

func dnsKey(q []byte) (string, uint16, bool) {
	if len(q) < 17 {
		return "", 0, false
	}
	i := 12
	for i < len(q) && q[i] != 0 {
		i += int(q[i]) + 1
	}
	if i+5 > len(q) {
		return "", 0, false
	}
	return string(q[12 : i+5]), binary.BigEndian.Uint16(q[i+1:]), true
}

func minTTL(msg []byte) uint32 {
	min := uint32(120)
	_ = msg
	return min
}

func (d *DNS) Query(q []byte) []byte {
	stats.dnsQ.Add(1)
	key, qtype, ok := dnsKey(q)
	if ok && qtype == 28 && !d.ipv6 { // no IPv6 in tunnel: answer AAAA with empty NOERROR
		r := append([]byte(nil), q...)
		r[2] = 0x81 | (q[2] & 0x01)
		r[3] = 0x80
		return r
	}
	if ok {
		d.mu.Lock()
		if e, hit := d.cache[key]; hit && time.Now().Before(e.until) {
			d.mu.Unlock()
			r := append([]byte(nil), e.ans...)
			r[0], r[1] = q[0], q[1]
			return r
		}
		d.mu.Unlock()
	}
	ctx, cancel := context.WithTimeout(context.Background(), 6*time.Second)
	defer cancel()
	ans, err := dohExchange(ctx, d.client, d.endpoint, q)
	if err != nil {
		// fallback to Cloudflare DoH by IP, direct
		ans, err = dohExchange(ctx, bootClient, bootDoH[rand.Intn(2)], q)
		if err != nil {
			return nil
		}
	}
	if ok && len(ans) >= 12 && ans[3]&0x0f == 0 {
		d.mu.Lock()
		if len(d.cache) > 4096 {
			d.cache = map[string]dnsEntry{}
		}
		d.cache[key] = dnsEntry{append([]byte(nil), ans...), time.Now().Add(time.Duration(minTTL(ans)) * time.Second)}
		d.mu.Unlock()
	}
	return ans
}
