//go:build windows

package main

import (
	"errors"
	"fmt"
	"os"
	"os/exec"
	"os/signal"
	"path/filepath"
	"strings"
	"syscall"
	"time"
	"unsafe"

	"github.com/jchv/go-webview2"
	"github.com/xjasonlyu/tun2socks/v2/core/device/tun"
	"golang.org/x/sys/windows"
	"golang.org/x/sys/windows/registry"
)

const platformName = "windows"
const tunNeedMsg = "TUN mode needs administrator: restart Nimbus as administrator"

func tunAllowed() bool { return isAdmin() }

func requestTunPrivileges() {
	app.publish(map[string]any{"t": "toast", "k": "needAdmin"})
	go func() {
		time.Sleep(900 * time.Millisecond)
		if relaunchElevated() == nil {
			app.Disconnect()
			os.Exit(0)
		}
	}()
}

func tunDialControl() (func(network, address string, c syscall.RawConn) error, error) {
	idx, err := bestInterface()
	if err != nil {
		return nil, err
	}
	return bindToInterface(idx), nil
}

var instanceMutex windows.Handle

func singleInstance() bool {
	name, _ := windows.UTF16PtrFromString("Local\\NimbusTunnelApp")
	h, err := windows.CreateMutex(nil, false, name)
	instanceMutex = h
	return !errors.Is(err, windows.ERROR_ALREADY_EXISTS)
}

func releaseInstance() {
	if instanceMutex != 0 {
		windows.CloseHandle(instanceMutex)
		instanceMutex = 0
	}
}

func showError(msg string) {
	windows.MessageBox(0, windows.StringToUTF16Ptr(msg), windows.StringToUTF16Ptr("Nimbus"), 0x10)
}

func waitForSignal() {
	c := make(chan os.Signal, 1)
	signal.Notify(c, os.Interrupt)
	<-c
}

func runWindow(url string) {
	localAppData, _ := os.UserCacheDir()
	w := webview2.NewWithOptions(webview2.WebViewOptions{
		AutoFocus:     true,
		DataPath:      filepath.Join(localAppData, "Nimbus", "WebView2"),
		WindowOptions: webview2.WindowOptions{Title: "Nimbus", Width: 960, Height: 720, IconId: 1, Center: true},
	})
	if w == nil {
		showError("Microsoft Edge WebView2 Runtime is required.\nhttps://go.microsoft.com/fwlink/p/?LinkId=2124703")
		return
	}
	defer w.Destroy()
	w.Navigate(url)
	w.Run()
}

var _ = fmt.Sprintf
var _ = exec.Command
var _ = strings.TrimSpace
var _ = unsafe.Pointer(nil)
var _ = tun.Driver
var _ = registry.CURRENT_USER

// ───────────────────────── TUN mode (Wintun) ─────────────────────────

const tunName = "Nimbus"

func (a *App) startTun(cfg *Config, pool *Pool, ipv6 bool) error {
	exe, _ := os.Executable()
	dll := filepath.Join(filepath.Dir(exe), "wintun.dll")
	if _, err := os.Stat(dll); err != nil {
		if err := os.WriteFile(dll, wintunDLL, 0o644); err != nil {
			return fmt.Errorf("cannot write wintun.dll next to Nimbus.exe: %w", err)
		}
	}
	dev, err := tun.Open(tunName, uint32(cfg.Settings.MTU))
	if err != nil {
		return fmt.Errorf("wintun: %w", err)
	}
	a.mu.Lock()
	a.tunDev = dev
	a.mu.Unlock()
	cmds := [][]string{
		{"interface", "ipv4", "set", "address", "name=" + tunName, "source=static", "address=10.111.0.2", "mask=255.255.255.0", "gateway=none"},
		{"interface", "ipv4", "set", "dnsservers", "name=" + tunName, "source=static", "address=10.111.0.53", "register=none", "validate=no"},
		{"interface", "ipv4", "set", "interface", tunName, "metric=1"},
		{"interface", "ipv4", "add", "route", "0.0.0.0/1", tunName, "10.111.0.1", "metric=1", "store=active"},
		{"interface", "ipv4", "add", "route", "128.0.0.0/1", tunName, "10.111.0.1", "metric=1", "store=active"},
		// capture IPv6 so it cannot leak around the tunnel (dropped or tunneled by the engine)
		{"interface", "ipv6", "add", "address", tunName, "fd00:111::2/64", "store=active"},
		{"interface", "ipv6", "add", "route", "::/1", tunName, "fd00:111::1", "metric=1", "store=active"},
		{"interface", "ipv6", "add", "route", "8000::/1", tunName, "fd00:111::1", "metric=1", "store=active"},
	}
	time.Sleep(400 * time.Millisecond) // let the adapter appear
	for _, c := range cmds {
		if out, err := netsh(c...); err != nil && !strings.Contains(c[2], "ipv6") {
			_ = out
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

func netsh(args ...string) (string, error) {
	cmd := exec.Command("netsh", args...)
	cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true, CreationFlags: 0x08000000}
	b, err := cmd.CombinedOutput()
	return string(b), err
}

var (
	iphlpapi             = windows.NewLazySystemDLL("iphlpapi.dll")
	procGetBestInterface = iphlpapi.NewProc("GetBestInterface")
)

func bestInterface() (uint32, error) {
	var idx uint32
	dst := uint32(0x01010101) // 1.1.1.1 (byte order irrelevant: all octets equal)
	r, _, _ := procGetBestInterface.Call(uintptr(dst), uintptr(unsafe.Pointer(&idx)))
	if r != 0 {
		return 0, syscall.Errno(r)
	}
	return idx, nil
}

func bindToInterface(idx uint32) func(network, address string, c syscall.RawConn) error {
	return func(network, address string, c syscall.RawConn) error {
		var serr error
		err := c.Control(func(fd uintptr) {
			h := windows.Handle(fd)
			if strings.HasSuffix(network, "6") {
				serr = windows.SetsockoptInt(h, windows.IPPROTO_IPV6, 31 /*IPV6_UNICAST_IF*/, int(idx))
				return
			}
			be := (idx&0xff)<<24 | (idx&0xff00)<<8 | (idx&0xff0000)>>8 | idx>>24 // htonl
			serr = windows.SetsockoptInt(h, windows.IPPROTO_IP, 31 /*IP_UNICAST_IF*/, int(be))
		})
		if err != nil {
			return err
		}
		return serr
	}
}

func isAdmin() bool {
	return windows.GetCurrentProcessToken().IsElevated()
}

func relaunchElevated() error {
	exe, _ := os.Executable()
	verb, _ := windows.UTF16PtrFromString("runas")
	file, _ := windows.UTF16PtrFromString(exe)
	args, _ := windows.UTF16PtrFromString("--connect")
	return windows.ShellExecute(0, verb, file, args, nil, windows.SW_SHOWNORMAL)
}

// ───────────────────────── system proxy ─────────────────────────

const inetKey = `Software\Microsoft\Windows\CurrentVersion\Internet Settings`

type proxySnapshot struct {
	Enable   uint64
	Server   string
	Override string
}

func readProxy() proxySnapshot {
	var s proxySnapshot
	k, err := registry.OpenKey(registry.CURRENT_USER, inetKey, registry.QUERY_VALUE)
	if err != nil {
		return s
	}
	defer k.Close()
	s.Enable, _, _ = k.GetIntegerValue("ProxyEnable")
	s.Server, _, _ = k.GetStringValue("ProxyServer")
	s.Override, _, _ = k.GetStringValue("ProxyOverride")
	return s
}

func writeProxy(s proxySnapshot) {
	k, err := registry.OpenKey(registry.CURRENT_USER, inetKey, registry.SET_VALUE)
	if err != nil {
		return
	}
	defer k.Close()
	k.SetDWordValue("ProxyEnable", uint32(s.Enable))
	k.SetStringValue("ProxyServer", s.Server)
	k.SetStringValue("ProxyOverride", s.Override)
	refreshInternetSettings()
}

func setSystemProxy(addr string) {
	writeProxy(proxySnapshot{Enable: 1, Server: addr, Override: "<local>;localhost;127.*;10.*;172.16.*;172.17.*;172.18.*;172.19.*;172.2*;172.30.*;172.31.*;192.168.*"})
}

func restoreProxy(s proxySnapshot) {
	if strings.HasPrefix(s.Server, "127.0.0.1:") && s.Enable == 1 { // our own leftover
		s.Enable, s.Server = 0, ""
	}
	writeProxy(s)
}

func clearSystemProxy() {
	s := readProxy()
	s.Enable = 0
	writeProxy(s)
}

var (
	wininet               = windows.NewLazySystemDLL("wininet.dll")
	procInternetSetOption = wininet.NewProc("InternetSetOptionW")
)

func refreshInternetSettings() {
	procInternetSetOption.Call(0, 39, 0, 0) // INTERNET_OPTION_SETTINGS_CHANGED
	procInternetSetOption.Call(0, 37, 0, 0) // INTERNET_OPTION_REFRESH
}

// clean up a proxy left behind by a crash
func repairProxy() {
	s := readProxy()
	if s.Enable == 1 && strings.HasPrefix(s.Server, "127.0.0.1:") {
		port := readStore().Settings["proxyPort"]
		if fmt.Sprintf("127.0.0.1:%v", port) == s.Server {
			s.Enable = 0
			writeProxy(s)
		}
	}
}

// ───────────────────────── autostart ─────────────────────────

func setAutostart(on bool) {
	k, err := registry.OpenKey(registry.CURRENT_USER, `Software\Microsoft\Windows\CurrentVersion\Run`, registry.SET_VALUE)
	if err != nil {
		return
	}
	defer k.Close()
	if on {
		exe, _ := os.Executable()
		k.SetStringValue("Nimbus", `"`+exe+`" --autostart`)
	} else {
		k.DeleteValue("Nimbus")
	}
}

// ───────────────────────── clipboard / shell ─────────────────────────

var (
	user32               = windows.NewLazySystemDLL("user32.dll")
	kernel32             = windows.NewLazySystemDLL("kernel32.dll")
	procOpenClipboard    = user32.NewProc("OpenClipboard")
	procCloseClipboard   = user32.NewProc("CloseClipboard")
	procGetClipboardData = user32.NewProc("GetClipboardData")
	procGlobalLock       = kernel32.NewProc("GlobalLock")
	procGlobalUnlock     = kernel32.NewProc("GlobalUnlock")
)

func readClipboard() string {
	if r, _, _ := procOpenClipboard.Call(0); r == 0 {
		return ""
	}
	defer procCloseClipboard.Call()
	h, _, _ := procGetClipboardData.Call(13) // CF_UNICODETEXT
	if h == 0 {
		return ""
	}
	p, _, _ := procGlobalLock.Call(h)
	if p == 0 {
		return ""
	}
	defer procGlobalUnlock.Call(h)
	return windows.UTF16PtrToString((*uint16)(unsafe.Pointer(p)))
}

func openURL(u string) {
	if !strings.HasPrefix(u, "https://") {
		return
	}
	verb, _ := windows.UTF16PtrFromString("open")
	file, _ := windows.UTF16PtrFromString(u)
	windows.ShellExecute(0, verb, file, nil, nil, windows.SW_SHOWNORMAL)
}
