package main

// Local mixed proxy (SOCKS5 + HTTP/HTTPS) on one port, carrying every connection through the tunnel.
// Used by the Windows "Proxy" mode; any app can also point at it manually.

import (
	"bufio"
	"context"
	"encoding/binary"
	"errors"
	"io"
	"net"
	"net/http"
	"strconv"
	"strings"
	"time"
)

type LocalProxy struct {
	ln   net.Listener
	pool *Pool
}

func StartLocalProxy(addr string, pool *Pool) (*LocalProxy, error) {
	ln, err := net.Listen("tcp", addr)
	if err != nil {
		return nil, err
	}
	p := &LocalProxy{ln: ln, pool: pool}
	go func() {
		for {
			c, err := ln.Accept()
			if err != nil {
				return
			}
			go p.handle(c)
		}
	}()
	return p, nil
}

func (p *LocalProxy) Addr() string { return p.ln.Addr().String() }
func (p *LocalProxy) Close()       { p.ln.Close() }

func (p *LocalProxy) open(host string, port uint16) (*Stream, error) {
	var lastErr error
	for attempt := 0; attempt < 2; attempt++ {
		ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
		s, err := p.pool.Get(ctx)
		cancel()
		if err != nil {
			lastErr = err
			continue
		}
		st, err := s.Connect(host, port)
		if err != nil {
			s.Close()
			lastErr = err
			continue
		}
		st.onRead = func(n int) { stats.down.Add(int64(n)) }
		st.onWrite = func(n int) { stats.up.Add(int64(n)) }
		return st, nil
	}
	stats.fails.Add(1)
	return nil, lastErr
}

func relay(a net.Conn, b net.Conn) {
	done := make(chan struct{}, 2)
	go func() { io.Copy(b, a); done <- struct{}{} }()
	go func() { io.Copy(a, b); done <- struct{}{} }()
	<-done
	select {
	case <-done:
	case <-time.After(5 * time.Second):
	}
}

func (p *LocalProxy) handle(c net.Conn) {
	defer c.Close()
	stats.active.Add(1)
	defer stats.active.Add(-1)
	c.SetReadDeadline(time.Now().Add(20 * time.Second))
	br := bufio.NewReader(c)
	first, err := br.Peek(1)
	if err != nil {
		return
	}
	if first[0] == 0x05 {
		p.socks5(c, br)
		return
	}
	p.http(c, br)
}

// SOCKS5, no auth, CONNECT only.
func (p *LocalProxy) socks5(c net.Conn, br *bufio.Reader) {
	hdr := make([]byte, 2)
	if _, err := io.ReadFull(br, hdr); err != nil {
		return
	}
	methods := make([]byte, hdr[1])
	if _, err := io.ReadFull(br, methods); err != nil {
		return
	}
	c.Write([]byte{5, 0})
	req := make([]byte, 4)
	if _, err := io.ReadFull(br, req); err != nil {
		return
	}
	if req[1] != 1 { // only CONNECT
		c.Write([]byte{5, 7, 0, 1, 0, 0, 0, 0, 0, 0})
		return
	}
	var host string
	switch req[3] {
	case 1:
		b := make([]byte, 4)
		io.ReadFull(br, b)
		host = net.IP(b).String()
	case 3:
		l := make([]byte, 1)
		io.ReadFull(br, l)
		b := make([]byte, l[0])
		io.ReadFull(br, b)
		host = string(b)
	case 4:
		b := make([]byte, 16)
		io.ReadFull(br, b)
		host = net.IP(b).String()
	default:
		c.Write([]byte{5, 8, 0, 1, 0, 0, 0, 0, 0, 0})
		return
	}
	pb := make([]byte, 2)
	if _, err := io.ReadFull(br, pb); err != nil {
		return
	}
	st, err := p.open(host, binary.BigEndian.Uint16(pb))
	if err != nil {
		c.Write([]byte{5, 5, 0, 1, 0, 0, 0, 0, 0, 0})
		return
	}
	defer st.Close()
	c.Write([]byte{5, 0, 0, 1, 0, 0, 0, 0, 0, 0})
	c.SetReadDeadline(time.Time{})
	relay(&bufConn{c, br}, st)
}

// HTTP proxy: CONNECT tunnels and plain-HTTP forwarding.
func (p *LocalProxy) http(c net.Conn, br *bufio.Reader) {
	req, err := http.ReadRequest(br)
	if err != nil {
		return
	}
	if req.Method == http.MethodConnect {
		host, port, err := splitHostPortDefault(req.Host, 443)
		if err != nil {
			return
		}
		st, err := p.open(host, port)
		if err != nil {
			io.WriteString(c, "HTTP/1.1 502 Bad Gateway\r\nContent-Length: 0\r\n\r\n")
			return
		}
		defer st.Close()
		io.WriteString(c, "HTTP/1.1 200 Connection Established\r\n\r\n")
		c.SetReadDeadline(time.Time{})
		relay(&bufConn{c, br}, st)
		return
	}
	if req.URL == nil || req.URL.Host == "" {
		io.WriteString(c, "HTTP/1.1 400 Bad Request\r\nContent-Length: 0\r\n\r\n")
		return
	}
	host, port, err := splitHostPortDefault(req.URL.Host, 80)
	if err != nil {
		return
	}
	st, err := p.open(host, port)
	if err != nil {
		io.WriteString(c, "HTTP/1.1 502 Bad Gateway\r\nContent-Length: 0\r\n\r\n")
		return
	}
	defer st.Close()
	req.Header.Del("Proxy-Connection")
	req.Header.Del("Proxy-Authorization")
	req.RequestURI = ""
	if err := req.Write(st); err != nil {
		return
	}
	c.SetReadDeadline(time.Time{})
	relay(&bufConn{c, br}, st)
}

func splitHostPortDefault(hp string, def uint16) (string, uint16, error) {
	if !strings.Contains(hp, ":") || strings.HasSuffix(hp, "]") {
		return strings.Trim(hp, "[]"), def, nil
	}
	h, ps, err := net.SplitHostPort(hp)
	if err != nil {
		return "", 0, err
	}
	n, err := strconv.Atoi(ps)
	if err != nil || n <= 0 || n > 65535 {
		return "", 0, errors.New("bad port")
	}
	return h, uint16(n), nil
}

// bufConn keeps bytes already buffered by the reader.
type bufConn struct {
	net.Conn
	r *bufio.Reader
}

func (b *bufConn) Read(p []byte) (int, error) { return b.r.Read(p) }
