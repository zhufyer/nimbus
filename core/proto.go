package main

// Nimbus tun/v1 client side.
//
//   C -> S  frame(1, cPub[65] | cNonce[16] | HMAC-SHA256(PSK, "hello"|cPub|cNonce))
//   S -> C  frame(2, sPub[65] | sNonce[16] | DER-ECDSA(identity, hello|sPub|sNonce))
//   keys    HKDF-SHA256(ECDH, salt=SHA256(transcript), info="tun/v1", 64)
//           client->server = okm[0:32], server->client = okm[32:64]
//   data    frame(3, seq[8] | AES-256-GCM(iv=seq|0000, aad=seq, cmd|payload))
//   cmds    1 connect(addr) 2 data 3 close 4 ping 5 pong

import (
	"bytes"
	"crypto/aes"
	"crypto/cipher"
	"crypto/ecdh"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/binary"
	"errors"
	"fmt"
	"io"
	"math/big"
	"net"
	"net/netip"
	"strconv"
	"sync"
	"time"

	"golang.org/x/crypto/hkdf"
)

const (
	frHello  = 1
	frServer = 2
	frData   = 3

	cmdConnect = 1
	cmdData    = 2
	cmdClose   = 3
	cmdPing    = 4
	cmdPong    = 5
)

// MsgConn is a message-oriented transport (one WebSocket binary message = one frame).
type MsgConn interface {
	ReadMessage() ([]byte, error)
	WriteMessage([]byte) error
	Close() error
}

func frame(t byte, body []byte) []byte {
	b := make([]byte, 5+len(body))
	b[0] = t
	binary.BigEndian.PutUint32(b[1:5], uint32(len(body)))
	copy(b[5:], body)
	return b
}

func unframe(b []byte) (byte, []byte, error) {
	if len(b) < 5 {
		return 0, nil, errors.New("frame too short")
	}
	if int(binary.BigEndian.Uint32(b[1:5])) != len(b)-5 {
		return 0, nil, errors.New("frame length mismatch")
	}
	return b[0], b[5:], nil
}

// Session is an authenticated, encrypted tunnel carrying one upstream TCP stream.
type Session struct {
	mc        MsgConn
	sendAEAD  cipher.AEAD
	recvAEAD  cipher.AEAD
	sendSeq   uint64
	recvSeq   uint64
	wmu       sync.Mutex
	Created   time.Time
	Handshake time.Duration
}

func ecdsaVerifyRaw(pubRaw []byte, msg, der []byte) bool {
	x, y := elliptic.Unmarshal(elliptic.P256(), pubRaw) //nolint:staticcheck // raw uncompressed point
	if x == nil {
		return false
	}
	pk := &ecdsa.PublicKey{Curve: elliptic.P256(), X: x, Y: y}
	h := sha256.Sum256(msg)
	return ecdsa.VerifyASN1(pk, h[:], der)
}

// Handshake runs the tun/v1 handshake over mc.
func Handshake(mc MsgConn, serverPub, psk []byte) (*Session, error) {
	start := time.Now()
	priv, err := ecdh.P256().GenerateKey(rand.Reader)
	if err != nil {
		return nil, err
	}
	cPub := priv.PublicKey().Bytes() // 65 bytes uncompressed
	cNonce := make([]byte, 16)
	rand.Read(cNonce)
	m := hmac.New(sha256.New, psk)
	m.Write([]byte("hello"))
	m.Write(cPub)
	m.Write(cNonce)
	hello := append(append(append([]byte{}, cPub...), cNonce...), m.Sum(nil)...)
	if err := mc.WriteMessage(frame(frHello, hello)); err != nil {
		return nil, err
	}
	raw, err := mc.ReadMessage()
	if err != nil {
		return nil, fmt.Errorf("handshake: %w", err)
	}
	t, body, err := unframe(raw)
	if err != nil || t != frServer || len(body) < 81+8 {
		return nil, errors.New("handshake: bad server frame (wrong PSK?)")
	}
	sPub, sNonce, sig := body[:65], body[65:81], body[81:]
	transcript := bytes.Join([][]byte{hello, sPub, sNonce}, nil)
	if !ecdsaVerifyRaw(serverPub, transcript, sig) {
		return nil, errors.New("handshake: server identity mismatch")
	}
	peer, err := ecdh.P256().NewPublicKey(sPub)
	if err != nil {
		return nil, err
	}
	shared, err := priv.ECDH(peer)
	if err != nil {
		return nil, err
	}
	salt := sha256.Sum256(transcript)
	okm := make([]byte, 64)
	if _, err := io.ReadFull(hkdf.New(sha256.New, shared, salt[:], []byte("tun/v1")), okm); err != nil {
		return nil, err
	}
	s := &Session{mc: mc, Created: time.Now(), Handshake: time.Since(start)}
	if s.sendAEAD, err = newGCM(okm[:32]); err != nil {
		return nil, err
	}
	if s.recvAEAD, err = newGCM(okm[32:]); err != nil {
		return nil, err
	}
	return s, nil
}

func newGCM(k []byte) (cipher.AEAD, error) {
	b, err := aes.NewCipher(k)
	if err != nil {
		return nil, err
	}
	return cipher.NewGCM(b)
}

func (s *Session) send(cmd byte, payload []byte) error {
	s.wmu.Lock()
	defer s.wmu.Unlock()
	seq := make([]byte, 8)
	binary.BigEndian.PutUint64(seq, s.sendSeq)
	iv := append(append([]byte{}, seq...), 0, 0, 0, 0)
	pt := make([]byte, 1+len(payload))
	pt[0] = cmd
	copy(pt[1:], payload)
	out := make([]byte, 8, 8+len(pt)+16)
	copy(out, seq)
	out = s.sendAEAD.Seal(out, iv, pt, seq)
	s.sendSeq++
	return s.mc.WriteMessage(frame(frData, out))
}

func (s *Session) recv() (byte, []byte, error) {
	raw, err := s.mc.ReadMessage()
	if err != nil {
		return 0, nil, err
	}
	t, body, err := unframe(raw)
	if err != nil {
		return 0, nil, err
	}
	if t != frData || len(body) < 8+16+1 {
		return 0, nil, errors.New("unexpected frame")
	}
	seq := body[:8]
	if binary.BigEndian.Uint64(seq) != s.recvSeq {
		return 0, nil, errors.New("bad sequence")
	}
	iv := append(append([]byte{}, seq...), 0, 0, 0, 0)
	pt, err := s.recvAEAD.Open(nil, iv, body[8:], seq)
	if err != nil {
		return 0, nil, err
	}
	s.recvSeq++
	return pt[0], pt[1:], nil
}

// Ping round-trips a ping frame (used to keep pooled sessions warm and measure latency).
func (s *Session) Ping(timeout time.Duration) (time.Duration, error) {
	nonce := make([]byte, 8)
	rand.Read(nonce)
	start := time.Now()
	if err := s.send(cmdPing, nonce); err != nil {
		return 0, err
	}
	type res struct {
		cmd byte
		p   []byte
		err error
	}
	ch := make(chan res, 1)
	go func() { c, p, e := s.recv(); ch <- res{c, p, e} }()
	select {
	case r := <-ch:
		if r.err != nil {
			return 0, r.err
		}
		if r.cmd != cmdPong || !bytes.Equal(r.p, nonce) {
			return 0, errors.New("bad pong")
		}
		return time.Since(start), nil
	case <-time.After(timeout):
		s.Close()
		return 0, errors.New("ping timeout")
	}
}

func (s *Session) Close() error { return s.mc.Close() }

// encodeAddr builds the CONNECT address: 1=IPv4, 3=domain, 4=IPv6.
func encodeAddr(host string, port uint16) []byte {
	var b []byte
	if ip, err := netip.ParseAddr(host); err == nil {
		if ip.Is4() || ip.Is4In6() {
			a := ip.Unmap().As4()
			b = append([]byte{1}, a[:]...)
		} else {
			a := ip.As16()
			b = append([]byte{4}, a[:]...)
		}
	} else {
		if len(host) > 255 {
			host = host[:255]
		}
		b = append([]byte{3, byte(len(host))}, host...)
	}
	return append(b, byte(port>>8), byte(port))
}

// Stream turns a Session into a net.Conn connected to host:port.
type Stream struct {
	s       *Session
	rbuf    []byte
	closed  chan struct{}
	once    sync.Once
	readErr error
	onRead  func(int)
	onWrite func(int)
	local   net.Addr
	remote  net.Addr
}

func (s *Session) Connect(host string, port uint16) (*Stream, error) {
	if err := s.send(cmdConnect, encodeAddr(host, port)); err != nil {
		return nil, err
	}
	return &Stream{s: s, closed: make(chan struct{}),
		local:  &net.TCPAddr{},
		remote: &net.TCPAddr{IP: net.ParseIP(host), Port: int(port)}}, nil
}

func (c *Stream) Read(p []byte) (int, error) {
	for len(c.rbuf) == 0 {
		if c.readErr != nil {
			return 0, c.readErr
		}
		cmd, data, err := c.s.recv()
		if err != nil {
			c.readErr = io.EOF
			continue
		}
		switch cmd {
		case cmdData:
			c.rbuf = data
		case cmdClose:
			c.readErr = io.EOF
		}
	}
	n := copy(p, c.rbuf)
	c.rbuf = c.rbuf[n:]
	if c.onRead != nil {
		c.onRead(n)
	}
	return n, nil
}

const maxChunk = 32 * 1024

func (c *Stream) Write(p []byte) (int, error) {
	total := 0
	for len(p) > 0 {
		n := len(p)
		if n > maxChunk {
			n = maxChunk
		}
		if err := c.s.send(cmdData, p[:n]); err != nil {
			return total, err
		}
		if c.onWrite != nil {
			c.onWrite(n)
		}
		total += n
		p = p[n:]
	}
	return total, nil
}

func (c *Stream) Close() error {
	c.once.Do(func() {
		_ = c.s.send(cmdClose, nil)
		close(c.closed)
		c.s.Close()
	})
	return nil
}

func (c *Stream) LocalAddr() net.Addr              { return c.local }
func (c *Stream) RemoteAddr() net.Addr             { return c.remote }
func (c *Stream) SetDeadline(time.Time) error      { return nil }
func (c *Stream) SetReadDeadline(time.Time) error  { return nil }
func (c *Stream) SetWriteDeadline(time.Time) error { return nil }

func hostPort(addr string) (string, uint16, error) {
	h, p, err := net.SplitHostPort(addr)
	if err != nil {
		return "", 0, err
	}
	n, err := strconv.Atoi(p)
	if err != nil || n <= 0 || n > 65535 {
		return "", 0, errors.New("bad port")
	}
	return h, uint16(n), nil
}

var _ = big.NewInt
