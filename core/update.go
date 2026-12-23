//go:build windows || (linux && gui)

package main

// In-place updates: download the new build, check its SHA-256, swap it for the running file and restart.
// Settings live in the user's config folder, so nothing is reinstalled or lost.

import (
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
	"time"
)

var updating sync.Mutex

func cleanupOldBinary() {
	if exe, err := os.Executable(); err == nil {
		os.Remove(exe + ".old")
	}
}

func selfUpdate(url, sum string) {
	if !updating.TryLock() {
		return
	}
	defer updating.Unlock()
	fail := func(err error) { app.publish(map[string]any{"t": "update", "s": "error", "m": err.Error()}) }
	if !strings.HasPrefix(url, "https://") || len(sum) != 64 {
		fail(errors.New("bad update info"))
		return
	}
	exe, err := os.Executable()
	if err != nil {
		fail(err)
		return
	}
	if r, e := filepath.EvalSymlinks(exe); e == nil {
		exe = r
	}
	dir := filepath.Dir(exe)
	deb := strings.HasSuffix(url, ".deb")
	target := exe + ".new"
	if deb || !writable(dir) {
		target = filepath.Join(os.TempDir(), filepath.Base(url))
	}
	if err := download(url, target, sum); err != nil {
		os.Remove(target)
		fail(err)
		return
	}
	app.publish(map[string]any{"t": "update", "s": "installing"})
	switch {
	case runtime.GOOS == "linux" && deb:
		// packaged install (/opt/nimbus): let the package manager upgrade it in place
		if err := exec.Command("pkexec", "apt-get", "install", "-y", "--allow-downgrades", target).Run(); err != nil {
			if err2 := exec.Command("pkexec", "dpkg", "-i", target).Run(); err2 != nil {
				fail(fmt.Errorf("install: %v", err))
				return
			}
		}
	case target == exe+".new":
		os.Chmod(target, 0o755)
		if runtime.GOOS == "windows" {
			os.Remove(exe + ".old")
			if err := os.Rename(exe, exe+".old"); err != nil {
				fail(err)
				return
			}
		}
		if err := os.Rename(target, exe); err != nil {
			if runtime.GOOS == "windows" {
				os.Rename(exe+".old", exe)
			}
			fail(err)
			return
		}
		if runtime.GOOS == "linux" {
			// keep TUN permission when it was granted before (asks for the password once)
			if out, _ := exec.Command("getcap", exe+".old").Output(); len(out) > 0 {
				exec.Command("pkexec", "setcap", "cap_net_admin,cap_net_raw+ep", exe).Run()
			}
		}
	default:
		// read-only location without a package: install over it with the system's permission prompt
		if err := exec.Command("pkexec", "install", "-m", "755", target, exe).Run(); err != nil {
			fail(err)
			return
		}
	}
	app.publish(map[string]any{"t": "update", "s": "restart"})
	time.Sleep(600 * time.Millisecond)
	app.Disconnect()
	releaseInstance()
	cmd := exec.Command(exe, os.Args[1:]...)
	cmd.Stdout, cmd.Stderr = nil, nil
	if cmd.Start() == nil {
		os.Exit(0)
	}
}

func writable(dir string) bool {
	f, err := os.CreateTemp(dir, ".nimbus-w")
	if err != nil {
		return false
	}
	f.Close()
	os.Remove(f.Name())
	return true
}

func download(url, path, sum string) error {
	cl := &http.Client{Timeout: 10 * time.Minute}
	resp, err := cl.Get(url)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	if resp.StatusCode != 200 {
		return fmt.Errorf("download: HTTP %d", resp.StatusCode)
	}
	f, err := os.OpenFile(path, os.O_CREATE|os.O_TRUNC|os.O_WRONLY, 0o755)
	if err != nil {
		return err
	}
	h := sha256.New()
	total, done, last := resp.ContentLength, int64(0), time.Time{}
	buf := make([]byte, 64*1024)
	for {
		n, e := resp.Body.Read(buf)
		if n > 0 {
			if _, werr := f.Write(buf[:n]); werr != nil {
				f.Close()
				return werr
			}
			h.Write(buf[:n])
			done += int64(n)
			if total > 0 && time.Since(last) > 250*time.Millisecond {
				last = time.Now()
				app.publish(map[string]any{"t": "update", "s": "download", "p": done * 100 / total})
			}
		}
		if e == io.EOF {
			break
		}
		if e != nil {
			f.Close()
			return e
		}
	}
	f.Close()
	if hex.EncodeToString(h.Sum(nil)) != strings.ToLower(sum) {
		return errors.New("checksum mismatch")
	}
	return nil
}

// installKind names the build this copy updates from (a key in version.json "files").
func installKind() string {
	arch := map[string]string{"amd64": "x64", "arm64": "arm64"}[runtime.GOARCH]
	if runtime.GOOS == "windows" {
		return "windows-" + arch
	}
	exe, _ := os.Executable()
	if r, e := filepath.EvalSymlinks(exe); e == nil {
		exe = r
	}
	if strings.HasPrefix(exe, "/opt/nimbus/") {
		return "deb-" + arch
	}
	return "linux-" + arch
}
