package main

import (
	"context"
	"crypto/tls"
	"encoding/binary"
	"errors"
	"fmt"
	"io"
	"math/rand"
	"net"
	"net/http"
	"net/url"
	"strings"
	"sync"
	"syscall"
	"time"

	"github.com/gorilla/websocket"
	utls "github.com/refraction-networking/utls"
)

// ───────── resolver (the core runs outside the VPN, so it resolves on its own) ─────────

var bootDoH = []string{"https://1.1.1.1/dns-query", "https://1.0.0.1/dns-query", "https://8.8.8.8/dns-query"}

type cacheEntry struct {
	ips   []string
	until time.Time
}

var (
	resolveMu    sync.Mutex
	resolveCache = map[string]cacheEntry{}
)

func directHTTP() *http.Client {
	return &http.Client{Timeout: 6 * time.Second, Transport: &http.Transport{
		DialContext: func(ctx context.Context, n, a string) (net.Conn, error) {
			return newDialer(5*time.Second).DialContext(ctx, n, a)
		},
		TLSHandshakeTimeout: 5 * time.Second, ForceAttemptHTTP2: true, MaxIdleConnsPerHost: 4,
	}}
}

var bootClient *http.Client

func init() { bootClient = directHTTP() }

// dialControl, when set, binds outgoing sockets to the physical interface (Windows TUN mode),
// so the core's own traffic never loops back into the tunnel.
var dialControl func(network, address string, c syscall.RawConn) error

func newDialer(timeout time.Duration) *net.Dialer {
	return &net.Dialer{Timeout: timeout, KeepAlive: 30 * time.Second, Control: dialControl}
}

func buildQuery(name string, qtype uint16) []byte {
	b := []byte{byte(rand.Intn(256)), byte(rand.Intn(256)), 1, 0, 0, 1, 0, 0, 0, 0, 0, 0}
	for _, l := range strings.Split(strings.TrimSuffix(name, "."), ".") {
		b = append(b, byte(len(l)))
		b = append(b, l...)
	}
	return append(b, 0, byte(qtype>>8), byte(qtype), 0, 1)
}

// parseA extracts A/AAAA answers from a DNS response.
func parseA(msg []byte) []string {
	if len(msg) < 12 {
		return nil
	}
	qd, an := int(binary.BigEndian.Uint16(msg[4:])), int(binary.BigEndian.Uint16(msg[6:]))
	i := 12
	skip := func() bool {
		for i < len(msg) {
			l := int(msg[i])
			if l == 0 {
				i++
				return true
			}
			if l&0xc0 == 0xc0 {
				i += 2
				return true
			}
			i += 1 + l
		}
		return false
	}
	for k := 0; k < qd; k++ {
		if !skip() {
			return nil
		}
		i += 4
	}
	var out []string
	for k := 0; k < an && i < len(msg); k++ {
		if !skip() || i+10 > len(msg) {
			break
		}
		typ := binary.BigEndian.Uint16(msg[i:])
		rd := int(binary.BigEndian.Uint16(msg[i+8:]))
		i += 10
		if i+rd > len(msg) {
			break
		}
		if typ == 1 && rd == 4 {
			out = append(out, net.IP(msg[i:i+4]).String())
		} else if typ == 28 && rd == 16 {
			out = append(out, net.IP(msg[i:i+16]).String())
		}
		i += rd
	}
	return out
}

func dohExchange(ctx context.Context, client *http.Client, endpoint string, q []byte) ([]byte, error) {
	req, _ := http.NewRequestWithContext(ctx, "POST", endpoint, strings.NewReader(string(q)))
	req.Header.Set("content-type", "application/dns-message")
	req.Header.Set("accept", "application/dns-message")
	res, err := client.Do(req)
	if err != nil {
		return nil, err
	}
	defer res.Body.Close()
	if res.StatusCode != 200 {
		return nil, fmt.Errorf("doh http %d", res.StatusCode)
	}
	return io.ReadAll(io.LimitReader(res.Body, 65535))
}

func resolveHost(host string) ([]string, error) {
	if net.ParseIP(host) != nil {
		return []string{host}, nil
	}
	resolveMu.Lock()
	if e, ok := resolveCache[host]; ok && time.Now().Before(e.until) {
		resolveMu.Unlock()
		return e.ips, nil
	}
	resolveMu.Unlock()
	ctx, cancel := context.WithTimeout(context.Background(), 6*time.Second)
	defer cancel()
	type r struct{ ips []string }
	ch := make(chan r, len(bootDoH)+1)
	q := buildQuery(host, 1)
	for _, ep := range bootDoH {
		go func(ep string) {
			m, err := dohExchange(ctx, bootClient, ep, q)
			if err != nil {
				ch <- r{}
				return
			}
			ch <- r{parseA(m)}
		}(ep)
	}
	go func() { // plain UDP as last resort
		ips, _ := (&net.Resolver{PreferGo: true, Dial: func(ctx context.Context, _, _ string) (net.Conn, error) {
			return newDialer(5*time.Second).DialContext(ctx, "udp", "8.8.8.8:53")
		}}).LookupHost(ctx, host)
		ch <- r{ips}
	}()
	for k := 0; k < len(bootDoH)+1; k++ {
		select {
		case x := <-ch:
			if len(x.ips) > 0 {
				resolveMu.Lock()
				resolveCache[host] = cacheEntry{x.ips, time.Now().Add(10 * time.Minute)}
				resolveMu.Unlock()
				return x.ips, nil
			}
		case <-ctx.Done():
			return nil, errors.New("resolve timeout")
		}
	}
	return nil, fmt.Errorf("cannot resolve %s", host)
}

// ───────── TLS ClientHello fragmentation (helps against SNI-based filtering) ─────────

type fragConn struct {
	net.Conn
	done  bool
	size  int
	delay time.Duration
}

func (f *fragConn) Write(p []byte) (int, error) {
	if f.done || len(p) < 6 || p[0] != 0x16 { // only the first TLS handshake record
		return f.Conn.Write(p)
	}
	f.done = true
	if tc, ok := f.Conn.(*net.TCPConn); ok {
		tc.SetNoDelay(true)
	}
	written := 0
	for len(p) > 0 {
		n := f.size + rand.Intn(f.size+1)
		if n > len(p) {
			n = len(p)
		}
		w, err := f.Conn.Write(p[:n])
		written += w
		if err != nil {
			return written, err
		}
		p = p[n:]
		if len(p) > 0 && f.delay > 0 {
			time.Sleep(f.delay)
		}
	}
	return written, nil
}

// ───────── WebSocket transport ─────────

type wsMsg struct{ c *websocket.Conn }

func (w wsMsg) ReadMessage() ([]byte, error) {
	for {
		t, b, err := w.c.ReadMessage()
		if err != nil {
			return nil, err
		}
		if t == websocket.BinaryMessage {
			return b, nil
		}
	}
}
func (w wsMsg) WriteMessage(b []byte) error { return w.c.WriteMessage(websocket.BinaryMessage, b) }
func (w wsMsg) Close() error                { return w.c.Close() }

type Dialer struct {
	P        *Profile
	Settings *Settings
}

func (d *Dialer) tlsDial(ctx context.Context, host string) (net.Conn, error) {
	targets := []string{}
	if d.P.CleanIP != "" {
		for _, ip := range strings.Split(d.P.CleanIP, ",") {
			if ip = strings.TrimSpace(ip); ip != "" {
				targets = append(targets, ip)
			}
		}
	}
	if len(targets) == 0 {
		ips, err := resolveHost(host)
		if err != nil {
			return nil, err
		}
		targets = ips
	}
	// IPv4 first (many mobile networks have no IPv6 route), random start, try up to 3.
	var v4, v6 []string
	for _, t := range targets {
		if ip := net.ParseIP(t); ip != nil && ip.To4() == nil {
			v6 = append(v6, t)
		} else {
			v4 = append(v4, t)
		}
	}
	rand.Shuffle(len(v4), func(i, j int) { v4[i], v4[j] = v4[j], v4[i] })
	order := append(v4, v6...)
	var raw net.Conn
	var err error
	for i, ip := range order {
		if i == 3 {
			break
		}
		raw, err = newDialer(5*time.Second).DialContext(ctx, "tcp", net.JoinHostPort(ip, "443"))
		if err == nil {
			break
		}
	}
	if raw == nil {
		if err == nil {
			err = errors.New("no address")
		}
		return nil, err
	}
	var conn net.Conn = raw
	if d.Settings.Fragment {
		conn = &fragConn{Conn: raw, size: 8, delay: 3 * time.Millisecond}
	}
	sni := host
	if d.P.SNI != "" {
		sni = d.P.SNI
	}
	if d.Settings.Fingerprint == "go" {
		tc := tls.Client(conn, &tls.Config{ServerName: sni, NextProtos: []string{"http/1.1"}, MinVersion: tls.VersionTLS12})
		if err := tc.HandshakeContext(ctx); err != nil {
			raw.Close()
			return nil, err
		}
		return tc, nil
	}
	id := utls.HelloChrome_Auto
	switch d.Settings.Fingerprint {
	case "firefox":
		id = utls.HelloFirefox_Auto
	case "safari":
		id = utls.HelloSafari_Auto
	case "edge":
		id = utls.HelloEdge_Auto
	}
	uc := utls.UClient(conn, &utls.Config{ServerName: sni, MinVersion: utls.VersionTLS12}, utls.HelloCustom)
	spec, err := utls.UTLSIdToSpec(id)
	if err != nil {
		raw.Close()
		return nil, err
	}
	for _, ext := range spec.Extensions { // WebSocket needs HTTP/1.1
		if a, ok := ext.(*utls.ALPNExtension); ok {
			a.AlpnProtocols = []string{"http/1.1"}
		}
	}
	if err := uc.ApplyPreset(&spec); err != nil {
		raw.Close()
		return nil, err
	}
	if err := uc.HandshakeContext(ctx); err != nil {
		raw.Close()
		return nil, err
	}
	return uc, nil
}

// Open dials the WebSocket and completes the tun/v1 handshake.
func (d *Dialer) Open(ctx context.Context) (*Session, error) {
	u, err := url.Parse(d.P.URL)
	if err != nil {
		return nil, err
	}
	host := u.Hostname()
	wd := websocket.Dialer{
		HandshakeTimeout: 10 * time.Second,
		ReadBufferSize:   64 * 1024, WriteBufferSize: 64 * 1024,
		NetDialTLSContext: func(ctx context.Context, _, _ string) (net.Conn, error) { return d.tlsDial(ctx, host) },
	}
	hdr := http.Header{}
	hdr.Set("User-Agent", "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36")
	if d.P.HostHeader != "" {
		hdr.Set("Host", d.P.HostHeader)
	}
	target := d.P.URL
	if d.P.Loc != "" {
		q := u.Query()
		q.Set("loc", d.P.Loc)
		u.RawQuery = q.Encode()
		target = u.String()
	}
	c, _, err := wd.DialContext(ctx, target, hdr)
	if err != nil {
		return nil, err
	}
	c.SetReadLimit(1 << 20)
	s, err := Handshake(wsMsg{c}, d.P.pub, d.P.psk)
	if err != nil {
		c.Close()
		return nil, err
	}
	return s, nil
}
