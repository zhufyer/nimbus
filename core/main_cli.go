//go:build !windows && !gui

package main

import (
	"bufio"
	"context"
	"fmt"
	"os"
	"os/signal"
	"sync"
	"syscall"
	"time"
)

func main() {
	if len(os.Args) < 3 {
		fmt.Fprintln(os.Stderr, "usage: nimbus run|proxy|probe|selftest|scan <config.json> [listen addr for proxy, default 127.0.0.1:10808]")
		os.Exit(2)
	}
	cfg, err := loadConfig(os.Args[2])
	if err != nil {
		emit(map[string]any{"t": "state", "s": "error", "m": err.Error()})
		os.Exit(1)
	}
	d := &Dialer{P: &cfg.Profile, Settings: &cfg.Settings}
	switch os.Args[1] {
	case "probe":
		probe(d)
	case "scan":
		scan(cfg)
	case "selftest":
		selftest(d)
	case "run":
		run(cfg, d)
	case "proxy":
		runProxy(cfg, d)
	default:
		os.Exit(2)
	}
}

func run(cfg *Config, d *Dialer) {
	stop := make(chan struct{})
	var once sync.Once
	quit := func() { once.Do(func() { close(stop) }) }
	go func() { // stdin closed => stop
		r := bufio.NewReader(os.Stdin)
		for {
			if _, err := r.ReadString('\n'); err != nil {
				quit()
				return
			}
		}
	}()
	sig := make(chan os.Signal, 1)
	signal.Notify(sig, syscall.SIGTERM, syscall.SIGINT)
	go func() { <-sig; quit() }()

	emit(map[string]any{"t": "state", "s": "connecting"})
	pool := NewPool(d, cfg.Settings.PoolSize)
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	first, err := d.Open(ctx)
	cancel()
	if err != nil {
		emit(map[string]any{"t": "state", "s": "error", "m": friendly(err)})
		os.Exit(1)
	}
	rtt, _ := first.Ping(5 * time.Second)
	pool.Put(first)
	pool.Start()

	fd, err := receiveTunFD(cfg.Sock, 15*time.Second)
	if err != nil {
		emit(map[string]any{"t": "state", "s": "error", "m": "tun: " + err.Error()})
		os.Exit(1)
	}
	eng, err := StartEngine(fd, cfg, pool)
	if err != nil {
		emit(map[string]any{"t": "state", "s": "error", "m": "stack: " + err.Error()})
		os.Exit(1)
	}
	emit(map[string]any{"t": "state", "s": "connected", "rtt": rtt.Milliseconds(), "handshake": first.Handshake.Milliseconds()})

	tick := time.NewTicker(time.Second)
	defer tick.Stop()
	for {
		select {
		case <-stop:
			eng.Close()
			pool.Close()
			emit(map[string]any{"t": "state", "s": "stopped"})
			return
		case <-tick.C:
			up, down, conns := stats.snapshot()
			emit(map[string]any{"t": "stats", "up": up, "down": down, "conns": conns, "pool": pool.Len(), "dnsq": stats.dnsQ.Load(), "fail": stats.fails.Load()})
		}
	}
}

// runProxy serves a local SOCKS5/HTTP proxy (desktop Linux/macOS, or for testing).
func runProxy(cfg *Config, d *Dialer) {
	addr := "127.0.0.1:10808"
	if len(os.Args) > 3 {
		addr = os.Args[3]
	}
	pool := NewPool(d, cfg.Settings.PoolSize)
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	first, err := d.Open(ctx)
	cancel()
	if err != nil {
		emit(map[string]any{"t": "state", "s": "error", "m": friendly(err)})
		os.Exit(1)
	}
	pool.Put(first)
	pool.Start()
	lp, err := StartLocalProxy(addr, pool)
	if err != nil {
		emit(map[string]any{"t": "state", "s": "error", "m": err.Error()})
		os.Exit(1)
	}
	emit(map[string]any{"t": "state", "s": "connected", "proxy": lp.Addr()})
	sig := make(chan os.Signal, 1)
	signal.Notify(sig, syscall.SIGTERM, syscall.SIGINT)
	<-sig
	lp.Close()
	pool.Close()
}
