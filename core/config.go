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
	return &c, nil
}

func probe(d *Dialer) { emit(probeRun(d)) }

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
	return map[string]any{"t": "result", "ok": true, "rtt": best.Milliseconds(), "setup": time.Since(t0).Milliseconds() - best.Milliseconds()*3}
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
