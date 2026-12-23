package main

// nimbus core — runs as a child process of the Android app (libnimbus.so).
//
//   libnimbus.so run   <config.json>   VPN mode: receives the TUN fd over a unix socket
//   libnimbus.so probe <config.json>   handshake + ping latency for a profile
//   libnimbus.so scan  <config.json>   find fast Cloudflare edge IPs for the profile host
//
// Output is newline-delimited JSON on stdout: {"t":"state"|"stats"|"log"|"result", ...}.
// The app stops the core by closing stdin.

import (
	"context"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"net/url"
	"os"
	"strings"
	"sync"
	"time"

	_ "golang.org/x/crypto/x509roots/fallback" // CA roots if the device store is unreadable
)

type Profile struct {
	Name       string `json:"name"`
	URL        string `json:"url"`
	Pub        string `json:"pub"`
	PSK        string `json:"psk"`
	CleanIP    string `json:"cleanIp,omitempty"`
	SNI        string `json:"sni,omitempty"`
	HostHeader string `json:"hostHeader,omitempty"`
	Loc        string `json:"loc,omitempty"` // exit location (relay region); empty = best (nearest edge)
	Trace      bool   `json:"trace,omitempty"` // probe: also report the exit IP and country
	pub, psk   []byte
}

type Settings struct {
	Fingerprint string `json:"fingerprint"` // chrome|firefox|safari|edge|go
	Fragment    bool   `json:"fragment"`
	PoolSize    int    `json:"poolSize"`
	MTU         int    `json:"mtu"`
	DoH         string `json:"doh"` // DNS for tunneled apps; empty = https://<profile host>/dns-query
	IPv6        bool   `json:"ipv6"`
	ScanCount   int    `json:"scanCount"`
	Location    string `json:"location,omitempty"` // selected exit location; "" or "best" = nearest edge
}

type Config struct {
	Profile  Profile  `json:"profile"`
	Settings Settings `json:"settings"`
	Sock     string   `json:"sock"`
}

var outMu sync.Mutex

func emit(v map[string]any) {
	b, _ := json.Marshal(v)
	outMu.Lock()
	os.Stdout.Write(append(b, '\n'))
	outMu.Unlock()
}
func logf(level, f string, a ...any) {
	emit(map[string]any{"t": "log", "l": level, "m": fmt.Sprintf(f, a...)})
}

func loadConfig(path string) (*Config, error) {
	b, err := os.ReadFile(path)
	if err != nil {
		return nil, err
	}
	var c Config
	if err := json.Unmarshal(b, &c); err != nil {
		return nil, err
	}
	p := &c.Profile
	if p.pub, err = hex.DecodeString(strings.TrimSpace(p.Pub)); err != nil || len(p.pub) != 65 {
		return nil, errors.New("profile: bad server public key")
	}
	if p.psk, err = hex.DecodeString(strings.TrimSpace(p.PSK)); err != nil || len(p.psk) == 0 {
		return nil, errors.New("profile: bad PSK")
	}
	if u, err := url.Parse(p.URL); err != nil || (u.Scheme != "wss" && u.Scheme != "ws") {
		return nil, errors.New("profile: bad tunnel URL")
	}
	s := &c.Settings
	if s.PoolSize <= 0 {
		s.PoolSize = 3
	}
	if s.PoolSize > 8 {
		s.PoolSize = 8
	}
	if s.MTU < 1280 || s.MTU > 9000 {
		s.MTU = 1500
	}
	if s.Fingerprint == "" {
		s.Fingerprint = "chrome"
	}
	if s.DoH == "" {
		u, _ := url.Parse(p.URL)
		s.DoH = "https://" + u.Host + "/dns-query"
	}
	if s.ScanCount <= 0 {
		s.ScanCount = 120
	}
	if p.Loc == "" && s.Location != "best" {
		p.Loc = s.Location
	}
	if p.Loc == "best" || !validLoc(p.Loc) {
		p.Loc = ""
	}
	return &c, nil
}

func validLoc(l string) bool {
	if l == "" || len(l) > 40 {
		return false
	}
	for _, r := range l {
		if !(r >= 'a' && r <= 'z' || r >= '0' && r <= '9' || r == '-') {
			return false
		}
	}
	return true
}

func probe(d *Dialer) { emit(probeRun(d)) }

// exitTrace opens one stream through the session and asks ip-api.com who we are: it measures the
// time to the first byte through the exit and reports the public IP and country the internet sees.
func exitTrace(s *Session) (rtt time.Duration, ip, country string, err error) {
	t0 := time.Now()
	st, err := s.Connect("ip-api.com", 80)
	if err != nil {
		return 0, "", "", err
	}
	defer st.Close()
	if _, err = st.Write([]byte("GET /line/?fields=status,query,countryCode HTTP/1.1\r\nHost: ip-api.com\r\nUser-Agent: nimbus\r\nConnection: close\r\n\r\n")); err != nil {
		return 0, "", "", err
	}
	done := make(chan struct{})
	var body []byte
	go func() {
		defer close(done)
		buf := make([]byte, 4096)
		for len(body) < 16384 {
			n, e := st.Read(buf)
			if n > 0 {
				if rtt == 0 {
					rtt = time.Since(t0)
				}
				body = append(body, buf[:n]...)
				if i := strings.Index(string(body), "\r\n\r\n"); i >= 0 && strings.Count(string(body[i:]), "\n") >= 6 {
					return
				}
			}
			if e != nil {
				return
			}
		}
	}()
	select {
	case <-done:
	case <-time.After(10 * time.Second):
		return 0, "", "", errors.New("exit timeout")
	}
	if i := strings.Index(string(body), "\r\n\r\n"); i >= 0 {
		f := strings.Fields(string(body[i+4:]))
		if len(f) >= 3 && f[0] == "success" {
			country, ip = f[1], f[2]
		}
	}
	if rtt == 0 || ip == "" {
		return 0, "", "", errors.New("location unreachable")
	}
	return rtt, ip, country, nil
}

func probeRun(d *Dialer) map[string]any {
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	t0 := time.Now()
	s, err := d.Open(ctx)
	if err != nil {
		return map[string]any{"t": "result", "ok": false, "m": friendly(err)}
	}
	defer s.Close()
	best := time.Hour
	for i := 0; i < 3; i++ {
		if rtt, err := s.Ping(4 * time.Second); err == nil && rtt < best {
			best = rtt
		}
	}
	if best == time.Hour {
		return map[string]any{"t": "result", "ok": false, "m": "no pong"}
	}
	res := map[string]any{"t": "result", "ok": true, "rtt": best.Milliseconds(), "setup": time.Since(t0).Milliseconds() - best.Milliseconds()*3}
	if d.P.Loc != "" || d.P.Trace {
		rtt, ip, cc, err := exitTrace(s)
		if err != nil && os.Getenv("NIMBUS_DEBUG") != "" {
			logf("w", "exit trace: %v", err)
		}
		if err != nil {
			if d.P.Loc != "" {
				return map[string]any{"t": "result", "ok": false, "m": "Location unavailable"}
			}
		} else {
			res["rtt"] = rtt.Milliseconds()
			res["ip"], res["country"] = ip, cc
		}
	}
	return res
}

func friendly(err error) string {
	m := err.Error()
	switch {
	case strings.Contains(m, "identity mismatch"):
		return "Server key mismatch — re-import the profile"
	case strings.Contains(m, "bad server frame"), strings.Contains(m, "close 1008"):
		return "Authentication failed — check the profile key"
	case strings.Contains(m, "resolve"):
		return "Cannot resolve server — try a Clean IP"
	case strings.Contains(m, "timeout"), strings.Contains(m, "i/o"):
		return "Server unreachable — try Clean IP or TLS fragment"
	case strings.Contains(m, "bad handshake"):
		return "Tunnel path rejected (HTTP) — check the URL"
	}
	return m
}
