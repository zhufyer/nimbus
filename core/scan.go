package main

import (
	"context"
	"encoding/binary"
	"math/rand"
	"net"
	"net/url"
	"sort"
	"strings"
	"sync"
	"time"
)

// Cloudflare edge ranges commonly reachable as "clean IPs".
var cfRanges = []string{"104.16.0.0/13", "104.24.0.0/14", "172.64.0.0/13", "162.159.0.0/16", "188.114.96.0/20", "141.101.64.0/18", "108.162.192.0/18", "190.93.240.0/20", "198.41.128.0/17", "173.245.48.0/20"}

func randomIP(cidr string) string {
	_, n, err := net.ParseCIDR(cidr)
	if err != nil {
		return ""
	}
	ones, _ := n.Mask.Size()
	base := binary.BigEndian.Uint32(n.IP.To4())
	host := uint32(rand.Int63n(1<<(32-ones)-2) + 1)
	ip := make(net.IP, 4)
	binary.BigEndian.PutUint32(ip, base+host)
	return ip.String()
}

type scanResult struct {
	IP  string `json:"ip"`
	TLS int64  `json:"tls"`
	RTT int64  `json:"rtt,omitempty"`
	OK  bool   `json:"ok"`
}

func scan(cfg *Config) { emit(scanRun(cfg, emit)) }

func scanRun(cfg *Config, progress func(map[string]any)) map[string]any {
	u, _ := url.Parse(cfg.Profile.URL)
	host := u.Hostname()
	count := cfg.Settings.ScanCount
	ips := make([]string, 0, count)
	seen := map[string]bool{}
	for len(ips) < count {
		ip := randomIP(cfRanges[rand.Intn(len(cfRanges))])
		if ip != "" && !seen[ip] {
			seen[ip] = true
			ips = append(ips, ip)
		}
	}
	var mu sync.Mutex
	var found []scanResult
	sem := make(chan struct{}, 24)
	var wg sync.WaitGroup
	done := 0
	for _, ip := range ips {
		wg.Add(1)
		sem <- struct{}{}
		go func(ip string) {
			defer wg.Done()
			defer func() { <-sem }()
			p := cfg.Profile
			p.CleanIP = ip
			d := &Dialer{P: &p, Settings: &cfg.Settings}
			ctx, cancel := context.WithTimeout(context.Background(), 2500*time.Millisecond)
			t0 := time.Now()
			c, err := d.tlsDial(ctx, host)
			cancel()
			mu.Lock()
			done++
			if err == nil {
				c.Close()
				found = append(found, scanResult{IP: ip, TLS: time.Since(t0).Milliseconds()})
			}
			if done%10 == 0 {
				progress(map[string]any{"t": "progress", "done": done, "total": len(ips), "found": len(found)})
			}
			mu.Unlock()
		}(ip)
	}
	wg.Wait()
	sort.Slice(found, func(i, j int) bool { return found[i].TLS < found[j].TLS })
	if len(found) > 8 {
		found = found[:8]
	}
	// verify the best candidates carry the real tunnel
	for i := range found {
		p := cfg.Profile
		p.CleanIP = found[i].IP
		d := &Dialer{P: &p, Settings: &cfg.Settings}
		ctx, cancel := context.WithTimeout(context.Background(), 8*time.Second)
		s, err := d.Open(ctx)
		cancel()
		if err != nil {
			continue
		}
		if rtt, err := s.Ping(4 * time.Second); err == nil {
			found[i].OK, found[i].RTT = true, rtt.Milliseconds()
		}
		s.Close()
	}
	sort.SliceStable(found, func(i, j int) bool {
		if found[i].OK != found[j].OK {
			return found[i].OK
		}
		return found[i].RTT+found[i].TLS < found[j].RTT+found[j].TLS
	})
	return map[string]any{"t": "result", "ok": len(found) > 0, "ips": found, "host": strings.ToLower(host)}
}
