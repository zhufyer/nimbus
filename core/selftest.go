package main

import (
	"bufio"
	"context"
	"crypto/tls"
	"fmt"
	"strings"
	"time"
)

// selftest opens real streams through the tunnel and performs HTTPS requests.
func selftest(d *Dialer) { emit(selftestRun(d)) }

func selftestRun(d *Dialer) map[string]any {
	targets := []struct{ name, host string }{
		{"Google", "www.google.com"}, {"Cloudflare", "www.cloudflare.com"}, {"Telegram", "web.telegram.org"},
		{"YouTube", "www.youtube.com"}, {"Instagram", "www.instagram.com"}, {"X", "x.com"},
	}
	type res struct {
		Name   string `json:"name"`
		OK     bool   `json:"ok"`
		MS     int64  `json:"ms"`
		Status string `json:"status,omitempty"`
		Err    string `json:"err,omitempty"`
	}
	out := make([]res, len(targets))
	ch := make(chan int, len(targets))
	for i, t := range targets {
		go func(i int, name, host string) {
			defer func() { ch <- i }()
			r := res{Name: name}
			t0 := time.Now()
			ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
			defer cancel()
			s, err := d.Open(ctx)
			if err != nil {
				r.Err = friendly(err)
				out[i] = r
				return
			}
			st, err := s.Connect(host, 443)
			if err != nil {
				r.Err = err.Error()
				out[i] = r
				return
			}
			defer st.Close()
			tc := tls.Client(st, &tls.Config{ServerName: host, NextProtos: []string{"http/1.1"}})
			done := make(chan error, 1)
			go func() {
				if err := tc.Handshake(); err != nil {
					done <- err
					return
				}
				fmt.Fprintf(tc, "HEAD / HTTP/1.1\r\nHost: %s\r\nUser-Agent: Nimbus\r\nConnection: close\r\n\r\n", host)
				line, err := bufio.NewReader(tc).ReadString('\n')
				r.Status = strings.TrimSpace(line)
				done <- err
			}()
			select {
			case err = <-done:
			case <-ctx.Done():
				err = ctx.Err()
			}
			r.MS = time.Since(t0).Milliseconds()
			if err != nil {
				r.Err = err.Error()
			} else {
				r.OK = strings.HasPrefix(r.Status, "HTTP/")
			}
			out[i] = r
		}(i, t.name, t.host)
	}
	for range targets {
		<-ch
	}
	return map[string]any{"t": "result", "ok": true, "tests": out}
}
