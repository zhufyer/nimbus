//go:build linux && gui

package main

// Linux desktop: the UI opens in an app window (Chromium/Chrome/Edge/Brave "--app" mode, falling back
// to the default browser). Proxy mode sets the GNOME or KDE system proxy. TUN mode needs
// CAP_NET_ADMIN + CAP_NET_RAW (install.sh grants them with setcap) or root.

import (
	"bufio"
	"errors"
	"fmt"
	"net"
	"os"
	"os/exec"
	"os/signal"
	"path/filepath"
	"strconv"
	"strings"
	"syscall"
	"time"

	"github.com/vishvananda/netlink"
	"github.com/xjasonlyu/tun2socks/v2/core/device/tun"
	"golang.org/x/sys/unix"
)

const platformName = "linux"
const tunNeedMsg = "TUN mode needs network permissions: run 'sudo setcap cap_net_admin,cap_net_raw+ep <nimbus>' (install.sh does this) or start Nimbus with sudo"

// ───────── privileges ─────────

func capEff() uint64 {
	f, err := os.Open("/proc/self/status")
	if err != nil {
		return 0
	}
	defer f.Close()
	sc := bufio.NewScanner(f)
	for sc.Scan() {
		if strings.HasPrefix(sc.Text(), "CapEff:") {
			v, _ := strconv.ParseUint(strings.TrimSpace(strings.TrimPrefix(sc.Text(), "CapEff:")), 16, 64)
			return v
		}
	}
	return 0
}

func tunAllowed() bool {
	if os.Geteuid() == 0 {
		return true
	}
	c := capEff()
	return c&(1<<12) != 0 && c&(1<<13) != 0 // CAP_NET_ADMIN, CAP_NET_RAW
}

func requestTunPrivileges() {
	app.setState("error", tunNeedMsg)
}

// ───────── TUN ─────────

const tunName = "nimbus0"

func defaultIface() (string, error) {
	routes, err := netlink.RouteGet(net.ParseIP("1.1.1.1"))
	if err != nil || len(routes) == 0 {
		return "", errors.New("no default route")
	}
	l, err := netlink.LinkByIndex(routes[0].LinkIndex)
	if err != nil {
		return "", err
	}
	return l.Attrs().Name, nil
}

func tunDialControl() (func(network, address string, c syscall.RawConn) error, error) {
	ifc, err := defaultIface()
	if err != nil {
		return nil, err
	}
	if ifc == tunName {
		return nil, errors.New("tunnel already active")
	}
	return func(network, address string, c syscall.RawConn) error {
		var serr error
		err := c.Control(func(fd uintptr) { serr = unix.BindToDevice(int(fd), ifc) })
		if err != nil {
			return err
		}
		return serr
	}, nil
}

func (a *App) startTun(cfg *Config, pool *Pool, ipv6 bool) error {
	dev, err := tun.Open(tunName, uint32(cfg.Settings.MTU))
	if err != nil {
		return fmt.Errorf("tun: %w", err)
	}
	a.mu.Lock()
	a.tunDev = dev
	a.mu.Unlock()
	link, err := netlink.LinkByName(tunName)
	if err != nil {
		return err
	}
	addr, _ := netlink.ParseAddr("10.111.0.2/24")
	if err := netlink.AddrAdd(link, addr); err != nil && !errors.Is(err, unix.EEXIST) {
		return fmt.Errorf("address: %w", err)
	}
	if err := netlink.LinkSetUp(link); err != nil {
		return err
	}
	for _, cidr := range []string{"0.0.0.0/1", "128.0.0.0/1"} {
		_, dst, _ := net.ParseCIDR(cidr)
		if err := netlink.RouteReplace(&netlink.Route{LinkIndex: link.Attrs().Index, Dst: dst, Scope: netlink.SCOPE_LINK}); err != nil {
			return fmt.Errorf("route %s: %w", cidr, err)
		}
	}
	// capture IPv6 too, so it never leaks around the tunnel (best effort: hosts may have IPv6 disabled)
	if a6, err := netlink.ParseAddr("fd00:111::2/64"); err == nil {
		if netlink.AddrAdd(link, a6) == nil {
			for _, cidr := range []string{"::/1", "8000::/1"} {
				_, dst, _ := net.ParseCIDR(cidr)
				netlink.RouteReplace(&netlink.Route{LinkIndex: link.Attrs().Index, Dst: dst, Scope: netlink.SCOPE_LINK})
			}
		}
	}
	eng, err := StartEngineDevice(dev, cfg, pool)
	if err != nil {
		return err
	}
	a.mu.Lock()
	a.eng = eng
	a.mu.Unlock()
	return nil
}

// ───────── system proxy (GNOME / KDE) ─────────

type proxySnapshot struct {
	Gnome string // previous org.gnome.system.proxy mode
	KDE   string // previous kioslaverc ProxyType
}

func run(name string, args ...string) (string, error) {
	if _, err := exec.LookPath(name); err != nil {
		return "", err
	}
	out, err := exec.Command(name, args...).CombinedOutput()
	return strings.TrimSpace(string(out)), err
}

func kdeTool() string {
	for _, t := range []string{"kwriteconfig6", "kwriteconfig5"} {
		if _, err := exec.LookPath(t); err == nil {
			return t
		}
	}
	return ""
}

func readProxy() proxySnapshot {
	var s proxySnapshot
	s.Gnome, _ = run("gsettings", "get", "org.gnome.system.proxy", "mode")
	s.Gnome = strings.Trim(s.Gnome, "'")
	if t := kdeTool(); t != "" {
		s.KDE, _ = run(strings.Replace(t, "write", "read", 1), "--file", "kioslaverc", "--group", "Proxy Settings", "--key", "ProxyType")
	}
	return s
}

func kdeNotify() {
	run("dbus-send", "--type=signal", "/KIO/Scheduler", "org.kde.KIO.Scheduler.reparseSlaveConfiguration", "string:")
}

func setSystemProxy(addr string) {
	host, port, _ := net.SplitHostPort(addr)
	for _, k := range []string{"http", "https", "socks"} {
		run("gsettings", "set", "org.gnome.system.proxy."+k, "host", host)
		run("gsettings", "set", "org.gnome.system.proxy."+k, "port", port)
	}
	run("gsettings", "set", "org.gnome.system.proxy", "ignore-hosts", "['localhost', '127.0.0.0/8', '::1', '10.0.0.0/8', '172.16.0.0/12', '192.168.0.0/16']")
	run("gsettings", "set", "org.gnome.system.proxy", "mode", "manual")
	if t := kdeTool(); t != "" {
		u := "http://" + host + " " + port
		for k, v := range map[string]string{"httpProxy": u, "httpsProxy": u, "socksProxy": "socks://" + host + " " + port, "NoProxyFor": "localhost,127.0.0.1,::1", "ProxyType": "1"} {
			run(t, "--file", "kioslaverc", "--group", "Proxy Settings", "--key", k, v)
		}
		kdeNotify()
	}
}

func restoreProxy(s proxySnapshot) {
	mode := s.Gnome
	if mode == "" || mode == "manual" {
		mode = "none"
	}
	run("gsettings", "set", "org.gnome.system.proxy", "mode", mode)
	if t := kdeTool(); t != "" {
		v := s.KDE
		if v == "" || v == "1" {
			v = "0"
		}
		run(t, "--file", "kioslaverc", "--group", "Proxy Settings", "--key", "ProxyType", v)
		kdeNotify()
	}
}

func clearSystemProxy() { restoreProxy(proxySnapshot{}) }

// clean up a proxy left behind by a crash
func repairProxy() {
	port := fmt.Sprint(readStore().Settings["proxyPort"])
	if h, _ := run("gsettings", "get", "org.gnome.system.proxy.http", "port"); h == port {
		if m, _ := run("gsettings", "get", "org.gnome.system.proxy", "mode"); strings.Trim(m, "'") == "manual" {
			if c, err := net.DialTimeout("tcp", "127.0.0.1:"+port, 300*time.Millisecond); err == nil {
				c.Close() // something is serving it; leave it alone
			} else {
				clearSystemProxy()
			}
		}
	}
}

// ───────── autostart / clipboard / shell ─────────

func setAutostart(on bool) {
	cfg, _ := os.UserConfigDir()
	f := filepath.Join(cfg, "autostart", "nimbus.desktop")
	if !on {
		os.Remove(f)
		return
	}
	exe, _ := os.Executable()
	os.MkdirAll(filepath.Dir(f), 0o755)
	os.WriteFile(f, []byte("[Desktop Entry]\nType=Application\nName=Nimbus\nExec=\""+exe+"\" --autostart\nIcon=nimbus\nX-GNOME-Autostart-enabled=true\n"), 0o644)
}

func readClipboard() string {
	for _, c := range [][]string{{"wl-paste", "-n"}, {"xclip", "-o", "-selection", "clipboard"}, {"xsel", "-ob"}} {
		if out, err := run(c[0], c[1:]...); err == nil {
			return out
		}
	}
	return ""
}

func openURL(u string) {
	if strings.HasPrefix(u, "https://") {
		exec.Command("xdg-open", u).Start()
	}
}

// ───────── window / process ─────────

var lockFile *os.File

func singleInstance() bool {
	dir, _ := os.UserCacheDir()
	os.MkdirAll(filepath.Join(dir, "nimbus"), 0o700)
	f, err := os.OpenFile(filepath.Join(dir, "nimbus", "lock"), os.O_CREATE|os.O_RDWR, 0o600)
	if err != nil {
		return true
	}
	if unix.Flock(int(f.Fd()), unix.LOCK_EX|unix.LOCK_NB) != nil {
		fmt.Fprintln(os.Stderr, "Nimbus is already running")
		return false
	}
	lockFile = f
	return true
}

func releaseInstance() {
	if lockFile != nil {
		lockFile.Close()
		lockFile = nil
	}
}

func showError(msg string) {
	fmt.Fprintln(os.Stderr, "nimbus:", msg)
	if _, err := exec.LookPath("zenity"); err == nil {
		exec.Command("zenity", "--error", "--title=Nimbus", "--text="+msg).Run()
	} else if _, err := exec.LookPath("kdialog"); err == nil {
		exec.Command("kdialog", "--title", "Nimbus", "--error", msg).Run()
	}
}

func waitForSignal() {
	c := make(chan os.Signal, 1)
	signal.Notify(c, os.Interrupt, syscall.SIGTERM, syscall.SIGHUP)
	<-c
}

// runWindow shows the UI in a dedicated app window and returns when it is closed.
func runWindow(url string) {
	cache, _ := os.UserCacheDir()
	profile := filepath.Join(cache, "nimbus", "window")
	for _, b := range []string{"chromium", "chromium-browser", "google-chrome", "google-chrome-stable", "microsoft-edge", "microsoft-edge-stable", "brave-browser", "vivaldi-stable"} {
		path, err := exec.LookPath(b)
		if err != nil {
			continue
		}
		cmd := exec.Command(path, "--app="+url, "--user-data-dir="+profile, "--window-size=960,720", "--class=Nimbus",
			"--no-first-run", "--no-default-browser-check", "--disable-sync", "--disable-features=Translate")
		cmd.Env = append(os.Environ(), "no_proxy=127.0.0.1,localhost", "NO_PROXY=127.0.0.1,localhost")
		if cmd.Start() == nil {
			done := make(chan struct{})
			go func() { cmd.Wait(); close(done) }()
			sig := make(chan os.Signal, 1)
			signal.Notify(sig, os.Interrupt, syscall.SIGTERM, syscall.SIGHUP)
			select {
			case <-done:
			case <-sig:
				cmd.Process.Signal(syscall.SIGTERM)
			}
			return
		}
	}
	// no Chromium-based browser: open the default browser and keep running until interrupted
	fmt.Println("Nimbus is running at", url)
	exec.Command("xdg-open", url).Start()
	waitForSignal()
}
