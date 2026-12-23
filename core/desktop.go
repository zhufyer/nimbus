//go:build windows || (linux && gui)

package main

// Nimbus desktop (Windows, Linux): the shared app. A local API serves the same UI as Android;
// platform files provide the window, system proxy, TUN device and autostart.
//   proxy  local SOCKS5/HTTP proxy + the system proxy (no admin)
//   tun    full-system VPN (Windows: Wintun + administrator; Linux: CAP_NET_ADMIN)

import (
	"context"
	"crypto/rand"
	"embed"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"
)

//go:embed winui
var uiFS embed.FS

const version = "1.1.0"

var (
	dataDir   string
	storePath string
	token     string
	app       = &App{subs: map[chan []byte]struct{}{}}
)

// ───────────────────────── persistent store ─────────────────────────

type Store struct {
	Profiles []map[string]any `json:"profiles"`
	Selected string           `json:"selected"`
	Settings map[string]any   `json:"settings"`
	Total    int64            `json:"total"`
}

func defaultSettings() map[string]any {
	return map[string]any{"fingerprint": "chrome", "fragment": false, "poolSize": 3, "mtu": 1500, "doh": "", "ipv6": false,
		"bypassLan": true, "autoConnect": false, "autoReconnect": true, "lang": "en", "scanCount": 120,
		"mode": "proxy", "proxyPort": 10808, "autostart": false}
}

var storeMu sync.Mutex

func loadStore() *Store {
	s := &Store{Settings: defaultSettings()}
	if b, err := os.ReadFile(storePath); err == nil {
		var x Store
		if json.Unmarshal(b, &x) == nil {
			s.Profiles, s.Selected, s.Total = x.Profiles, x.Selected, x.Total
			for k, v := range x.Settings {
				s.Settings[k] = v
			}
		}
	}
	if s.Profiles == nil {
		s.Profiles = []map[string]any{}
	}
	return s
}

func saveStore(s *Store) {
	b, _ := json.MarshalIndent(s, "", "  ")
	tmp := storePath + ".tmp"
	if os.WriteFile(tmp, b, 0o600) == nil {
		os.Rename(tmp, storePath)
	}
}

func withStore(f func(s *Store)) {
	storeMu.Lock()
	defer storeMu.Unlock()
	s := loadStore()
	f(s)
	saveStore(s)
}

func readStore() *Store { storeMu.Lock(); defer storeMu.Unlock(); return loadStore() }

func selectedProfile(s *Store) map[string]any {
	for _, p := range s.Profiles {
		if p["id"] == s.Selected {
			return p
		}
	}
	if len(s.Profiles) > 0 {
		return s.Profiles[0]
	}
	return nil
}

func str(m map[string]any, k string) string { v, _ := m[k].(string); return v }
func num(m map[string]any, k string, d int) int {
	switch v := m[k].(type) {
	case float64:
		return int(v)
	case int:
		return v
	}
	return d
}
func boolean(m map[string]any, k string) bool { v, _ := m[k].(bool); return v }

func buildConfig(p map[string]any, set map[string]any) (*Config, error) {
	cfg := &Config{
		Profile: Profile{Name: str(p, "name"), URL: str(p, "url"), Pub: str(p, "pub"), PSK: str(p, "psk"), CleanIP: str(p, "cleanIp"), SNI: str(p, "sni"), Loc: str(p, "loc"), Trace: boolean(p, "trace")},
		Settings: Settings{Fingerprint: str(set, "fingerprint"), Fragment: boolean(set, "fragment"), PoolSize: num(set, "poolSize", 3),
			MTU: num(set, "mtu", 1500), DoH: str(set, "doh"), IPv6: boolean(set, "ipv6"), ScanCount: num(set, "scanCount", 120), Location: str(set, "location")},
	}
	b, _ := json.Marshal(cfg)
	f := filepath.Join(dataDir, "cfg.tmp")
	if err := os.WriteFile(f, b, 0o600); err != nil {
		return nil, err
	}
	defer os.Remove(f)
	return loadConfig(f)
}

// ───────────────────────── connection manager ─────────────────────────

type App struct {
	mu        sync.Mutex
	state     string
	msg       string
	since     int64
	rtt       int64
	profile   string
	pool      *Pool
	proxy     *LocalProxy
	eng       *Engine
	tunDev    interface{ Close() }
	stopStats chan struct{}
	prevProxy *proxySnapshot

	subMu sync.Mutex
	subs  map[chan []byte]struct{}
}

func (a *App) publish(v map[string]any) {
	b, _ := json.Marshal(v)
	a.subMu.Lock()
	for ch := range a.subs {
		select {
		case ch <- b:
		default:
		}
	}
	a.subMu.Unlock()
}

func (a *App) snapshot() map[string]any {
	a.mu.Lock()
	defer a.mu.Unlock()
	return map[string]any{"t": "state", "s": a.stateOr(), "m": a.msg, "since": a.since, "rtt": a.rtt, "profile": a.profile}
}
func (a *App) stateOr() string {
	if a.state == "" {
		return "disconnected"
	}
	return a.state
}
func (a *App) setState(s, m string) {
	a.mu.Lock()
	a.state, a.msg = s, m
	a.mu.Unlock()
	a.publish(a.snapshot())
}

func (a *App) Connect() {
	a.mu.Lock()
	if a.state == "connecting" || a.state == "connected" {
		a.mu.Unlock()
		return
	}
	a.state = "connecting"
	a.mu.Unlock()
	a.publish(a.snapshot())
	go func() {
		if err := a.connect(); err != nil {
			a.teardown()
			a.setState("error", friendly(err))
		}
	}()
}

func (a *App) connect() error {
	s := readStore()
	p := selectedProfile(s)
	if p == nil {
		return errors.New("Add a profile first")
	}
	cfg, err := buildConfig(p, s.Settings)
	if err != nil {
		return err
	}
	mode := str(s.Settings, "mode")
	if mode == "tun" && !tunAllowed() {
		return errors.New(tunNeedMsg)
	}
	a.mu.Lock()
	a.profile = cfg.Profile.Name
	a.mu.Unlock()

	// In TUN mode the core's own sockets are pinned to the physical interface first.
	if mode == "tun" {
		ctl, err := tunDialControl()
		if err != nil {
			return fmt.Errorf("no network: %w", err)
		}
		dialControl = ctl
	} else {
		dialControl = nil
	}

	d := &Dialer{P: &cfg.Profile, Settings: &cfg.Settings}
	pool := NewPool(d, cfg.Settings.PoolSize)
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	first, err := d.Open(ctx)
	cancel()
	if err != nil {
		return err
	}
	rtt, _ := first.Ping(5 * time.Second)
	pool.Put(first)
	pool.Start()
	a.mu.Lock()
	a.pool = pool
	a.mu.Unlock()

	if mode == "tun" {
		if err := a.startTun(cfg, pool, boolean(s.Settings, "ipv6")); err != nil {
			return err
		}
	} else {
		port := num(s.Settings, "proxyPort", 10808)
		lp, err := StartLocalProxy(fmt.Sprintf("127.0.0.1:%d", port), pool)
		if err != nil {
			return fmt.Errorf("port %d busy: %w", port, err)
		}
		a.mu.Lock()
		a.proxy = lp
		a.mu.Unlock()
		snap := readProxy()
		a.prevProxy = &snap
		setSystemProxy(fmt.Sprintf("127.0.0.1:%d", port))
	}

	a.mu.Lock()
	a.since = time.Now().UnixMilli()
	a.rtt = rtt.Milliseconds()
	a.state, a.msg = "connected", ""
	a.stopStats = make(chan struct{})
	stop := a.stopStats
	a.mu.Unlock()
	a.publish(a.snapshot())
	go a.statsLoop(stop)
	return nil
}

func (a *App) statsLoop(stop chan struct{}) {
	t := time.NewTicker(time.Second)
	defer t.Stop()
	var lastUp, lastDown int64
	for {
		select {
		case <-stop:
			return
		case <-t.C:
			up, down, conns := stats.snapshot()
			ru, rd := up-lastUp, down-lastDown
			if ru < 0 {
				ru = 0
			}
			if rd < 0 {
				rd = 0
			}
			lastUp, lastDown = up, down
			var total int64
			withStore(func(s *Store) { s.Total += ru + rd; total = s.Total })
			a.publish(map[string]any{"t": "stats", "up": up, "down": down, "rateUp": ru, "rateDown": rd, "conns": conns, "total": total, "pool": a.poolLen()})
		}
	}
}

func (a *App) poolLen() int {
	a.mu.Lock()
	defer a.mu.Unlock()
	if a.pool == nil {
		return 0
	}
	return a.pool.Len()
}

func (a *App) Disconnect() {
	a.teardown()
	a.setState("disconnected", "")
}

func (a *App) teardown() {
	a.mu.Lock()
	if a.stopStats != nil {
		close(a.stopStats)
		a.stopStats = nil
	}
	proxy, eng, dev, pool := a.proxy, a.eng, a.tunDev, a.pool
	a.proxy, a.eng, a.tunDev, a.pool = nil, nil, nil, nil
	a.since = 0
	a.mu.Unlock()
	if proxy != nil {
		proxy.Close()
		if a.prevProxy != nil {
			restoreProxy(*a.prevProxy)
			a.prevProxy = nil
		} else {
			clearSystemProxy()
		}
	}
	if eng != nil {
		eng.Close()
	} else if dev != nil {
		dev.Close()
	}
	if pool != nil {
		pool.Close()
	}
	dialControl = nil
	stats.up.Store(0)
	stats.down.Store(0)
}

// ───────────────────────── profile import ─────────────────────────

func importProfile(input string) map[string]any {
	text := strings.TrimSpace(input)
	if strings.HasPrefix(text, "nimbus://") {
		if i := strings.Index(text, "url="); i >= 0 {
			if u, err := urlUnescape(text[i+4:]); err == nil {
				text = u
			}
		}
	}
	if strings.HasPrefix(text, "https://") {
		c := &http.Client{Timeout: 12 * time.Second}
		res, err := c.Get(text)
		if err != nil {
			return map[string]any{"ok": false, "error": "invalid"}
		}
		b, _ := io.ReadAll(io.LimitReader(res.Body, 65536))
		res.Body.Close()
		text = string(b)
	}
	var p map[string]any
	if json.Unmarshal([]byte(text), &p) != nil {
		return map[string]any{"ok": false, "error": "invalid"}
	}
	u, pub, psk := str(p, "url"), strings.ToLower(str(p, "pub")), strings.ToLower(str(p, "psk"))
	if !strings.HasPrefix(u, "wss://") && !strings.HasPrefix(u, "ws://") {
		return map[string]any{"ok": false, "error": "bad_url"}
	}
	if b, err := hex.DecodeString(pub); err != nil || len(b) != 65 || b[0] != 4 {
		return map[string]any{"ok": false, "error": "bad_key"}
	}
	if b, err := hex.DecodeString(psk); err != nil || len(b) < 8 {
		return map[string]any{"ok": false, "error": "bad_psk"}
	}
	name := str(p, "name")
	if name == "" {
		name = "Nimbus"
	}
	id := make([]byte, 8)
	rand.Read(id)
	return map[string]any{"ok": true, "profile": map[string]any{"id": hex.EncodeToString(id), "name": name, "url": u, "pub": pub, "psk": psk,
		"cleanIp": str(p, "cleanIp"), "sni": str(p, "sni"), "added": time.Now().UnixMilli()}}
}

func urlUnescape(s string) (string, error) {
	r := strings.NewReplacer("%3A", ":", "%3a", ":", "%2F", "/", "%2f", "/", "%3F", "?", "%3f", "?", "%3D", "=", "%3d", "=", "%26", "&", "%25", "%")
	return r.Replace(s), nil
}

// ───────────────────────── local API for the UI ─────────────────────────

func profileFromJSON(s string) (map[string]any, error) {
	var p map[string]any
	err := json.Unmarshal([]byte(s), &p)
	return p, err
}

func apiCall(name string, args []json.RawMessage) any {
	arg := func(i int) string {
		if i >= len(args) {
			return ""
		}
		var s string
		if json.Unmarshal(args[i], &s) == nil {
			return s
		}
		return string(args[i])
	}
	switch name {
	case "platform":
		return platformName
	case "version":
		return version
	case "state":
		b, _ := json.Marshal(app.snapshot())
		return string(b)
	case "connect":
		s := readStore()
		if str(s.Settings, "mode") == "tun" && !tunAllowed() {
			requestTunPrivileges()
			return nil
		}
		app.Connect()
	case "disconnect":
		app.Disconnect()
	case "profiles":
		b, _ := json.Marshal(readStore().Profiles)
		return string(b)
	case "selected":
		return readStore().Selected
	case "select":
		id := arg(0)
		withStore(func(s *Store) { s.Selected = id })
		if app.snapshot()["s"] == "connected" {
			go func() { app.Disconnect(); app.Connect() }()
		}
	case "saveProfiles":
		var ps []map[string]any
		if json.Unmarshal([]byte(arg(0)), &ps) == nil {
			withStore(func(s *Store) { s.Profiles = ps })
		}
	case "settings":
		b, _ := json.Marshal(readStore().Settings)
		return string(b)
	case "saveSettings":
		var set map[string]any
		if json.Unmarshal([]byte(arg(0)), &set) == nil {
			prev := readStore().Settings
			withStore(func(s *Store) {
				for k, v := range set {
					s.Settings[k] = v
				}
			})
			if boolean(set, "autostart") != boolean(prev, "autostart") {
				setAutostart(boolean(set, "autostart"))
			}
		}
	case "splitApps":
		return "[]"
	case "saveSplitApps", "haptic", "openVpnSettings", "appIcon":
	case "totals":
		b, _ := json.Marshal(map[string]any{"total": readStore().Total})
		return string(b)
	case "resetTotals":
		withStore(func(s *Store) { s.Total = 0 })
	case "clipboard":
		return readClipboard()
	case "update":
		go selfUpdate(arg(0), arg(1))
		return true
	case "installKind":
		return installKind()
	case "openUrl":
		openURL(arg(0))
	case "importProfile":
		return importProfile(arg(0))
	case "apps":
		return []any{}
	case "probe", "selftest", "scan":
		p, err := profileFromJSON(arg(0))
		if err != nil {
			return map[string]any{"ok": false}
		}
		cfg, err := buildConfig(p, readStore().Settings)
		if err != nil {
			return map[string]any{"ok": false, "m": err.Error()}
		}
		d := &Dialer{P: &cfg.Profile, Settings: &cfg.Settings}
		switch name {
		case "probe":
			return probeRun(d)
		case "selftest":
			return selftestRun(d)
		default:
			cb := arg(1)
			return scanRun(cfg, func(m map[string]any) { m["cb"] = cb; app.publish(m) })
		}
	}
	return nil
}

func serveAPI() (string, error) {
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		return "", err
	}
	sub, _ := fs.Sub(uiFS, "winui")
	static := http.FileServer(http.FS(sub))
	mux := http.NewServeMux()
	auth := func(r *http.Request) bool {
		if c, err := r.Cookie("nt"); err == nil && c.Value == token {
			return true
		}
		return r.URL.Query().Get("t") == token
	}
	mux.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
		if !auth(r) {
			http.Error(w, "forbidden", 403)
			return
		}
		if r.URL.Query().Get("t") == token {
			http.SetCookie(w, &http.Cookie{Name: "nt", Value: token, Path: "/", HttpOnly: true, SameSite: http.SameSiteStrictMode})
		}
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("Content-Security-Policy", "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self' https://dev.staffwind.ir")
		static.ServeHTTP(w, r)
	})
	mux.HandleFunc("/api/", func(w http.ResponseWriter, r *http.Request) {
		if !auth(r) || r.Method != http.MethodPost || r.Header.Get("X-Nimbus") != "1" {
			http.Error(w, "forbidden", 403)
			return
		}
		var args []json.RawMessage
		json.NewDecoder(io.LimitReader(r.Body, 1<<20)).Decode(&args)
		res := apiCall(strings.TrimPrefix(r.URL.Path, "/api/"), args)
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]any{"v": res})
	})
	mux.HandleFunc("/events", func(w http.ResponseWriter, r *http.Request) {
		if !auth(r) {
			http.Error(w, "forbidden", 403)
			return
		}
		fl, ok := w.(http.Flusher)
		if !ok {
			return
		}
		w.Header().Set("Content-Type", "text/event-stream")
		w.Header().Set("Cache-Control", "no-store")
		ch := make(chan []byte, 64)
		app.subMu.Lock()
		app.subs[ch] = struct{}{}
		app.subMu.Unlock()
		defer func() { app.subMu.Lock(); delete(app.subs, ch); app.subMu.Unlock() }()
		snap, _ := json.Marshal(app.snapshot())
		fmt.Fprintf(w, "data: %s\n\n", snap)
		fl.Flush()
		ping := time.NewTicker(20 * time.Second)
		defer ping.Stop()
		for {
			select {
			case <-r.Context().Done():
				return
			case b := <-ch:
				fmt.Fprintf(w, "data: %s\n\n", b)
				fl.Flush()
			case <-ping.C:
				fmt.Fprint(w, ": ping\n\n")
				fl.Flush()
			}
		}
	})
	srv := &http.Server{Handler: mux, ReadHeaderTimeout: 10 * time.Second}
	go srv.Serve(ln)
	return "http://" + ln.Addr().String(), nil
}

// ───────────────────────── main ─────────────────────────

func main() {
	if !singleInstance() {
		return
	}
	appData, _ := os.UserConfigDir()
	dataDir = filepath.Join(appData, "Nimbus")
	os.MkdirAll(dataDir, 0o700)
	storePath = filepath.Join(dataDir, "store.json")
	repairProxy()
	cleanupOldBinary()

	tb := make([]byte, 24)
	rand.Read(tb)
	token = hex.EncodeToString(tb)
	base, err := serveAPI()
	if err != nil {
		showError(err.Error())
		return
	}

	s := readStore()
	autoConnect, headless := false, false
	for _, a := range os.Args[1:] {
		switch {
		case a == "--connect", a == "--autostart" && boolean(s.Settings, "autoConnect"):
			autoConnect = true
		case a == "--no-window":
			headless = true
		}
	}
	if autoConnect && selectedProfile(s) != nil {
		app.Connect()
	}
	url := base + "/?t=" + token
	if headless {
		fmt.Println(url)
		waitForSignal()
	} else {
		runWindow(url)
	}
	// window closed: always leave the system clean
	app.Disconnect()
}
