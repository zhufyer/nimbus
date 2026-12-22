//go:build !windows

package main

import (
	"errors"
	"net"
	"strconv"
	"syscall"
	"time"

	"github.com/xjasonlyu/tun2socks/v2/core/device/fdbased"
)

func StartEngine(fd int, cfg *Config, pool *Pool) (*Engine, error) {
	dev, err := fdbased.Open(strconv.Itoa(fd), uint32(cfg.Settings.MTU), 0)
	if err != nil {
		return nil, err
	}
	return StartEngineDevice(dev, cfg, pool)
}

// ───────── TUN fd over unix socket (SCM_RIGHTS) ─────────

func receiveTunFD(path string, timeout time.Duration) (int, error) {
	_ = syscall.Unlink(path)
	l, err := net.ListenUnix("unix", &net.UnixAddr{Name: path, Net: "unix"})
	if err != nil {
		return -1, err
	}
	defer l.Close()
	l.SetDeadline(time.Now().Add(timeout))
	c, err := l.AcceptUnix()
	if err != nil {
		return -1, err
	}
	defer c.Close()
	buf := make([]byte, 16)
	oob := make([]byte, syscall.CmsgSpace(4*4))
	_, oobn, _, _, err := c.ReadMsgUnix(buf, oob)
	if err != nil {
		return -1, err
	}
	msgs, err := syscall.ParseSocketControlMessage(oob[:oobn])
	if err != nil || len(msgs) == 0 {
		return -1, errors.New("no control message")
	}
	fds, err := syscall.ParseUnixRights(&msgs[0])
	if err != nil || len(fds) == 0 {
		return -1, errors.New("no fd")
	}
	c.Write([]byte{1})
	return fds[0], nil
}
