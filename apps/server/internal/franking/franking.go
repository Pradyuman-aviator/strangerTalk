// Package franking lets the server check that a reported message is real
// without being able to read chats.
//
//  1. The sender picks a random key for each message and attaches
//     commit = HMAC(key, text). The key travels inside the encrypted message,
//     so only the receiver learns it.
//  2. The server stamps the commit as it passes:
//     stamp = HMAC(secret, room, sender, number, time, commit).
//  3. A reporter reveals the text, key, commit and stamp of chosen messages.
//
// The stamp proves the commit went through this server from that person. The
// commit proves this exact text was inside. Nobody can edit a message and still
// pass both checks.
package franking

import (
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"fmt"
)

// Item is one message a reporter reveals, with its proof.
type Item struct {
	N      uint64 `json:"n"`
	TS     int64  `json:"ts"`
	Text   string `json:"text"`
	Key    string `json:"key"`
	Commit string `json:"commit"`
	Stamp  string `json:"stamp"`
}

// Stamper signs commits with a secret that lives only as long as the process,
// just like the rooms it signs for.
type Stamper struct{ secret []byte }

func New() *Stamper {
	secret := make([]byte, 32)
	rand.Read(secret) // never fails: crypto/rand stops the program instead
	return &Stamper{secret}
}

// Stamp signs message n, sent by side in room.
func (s *Stamper) Stamp(room string, side int, n uint64, ts int64, commit string) string {
	return sign(s.secret, fmt.Sprintf("%s|%d|%d|%d|%s", room, side, n, ts, commit))
}

// Genuine reports whether side really sent this text in this room.
func (s *Stamper) Genuine(room string, side int, it Item) bool {
	key, err := base64.StdEncoding.DecodeString(it.Key)
	return err == nil && len(key) == 32 &&
		hmac.Equal([]byte(s.Stamp(room, side, it.N, it.TS, it.Commit)), []byte(it.Stamp)) &&
		hmac.Equal([]byte(sign(key, it.Text)), []byte(it.Commit))
}

func sign(key []byte, msg string) string {
	h := hmac.New(sha256.New, key)
	h.Write([]byte(msg))
	return base64.StdEncoding.EncodeToString(h.Sum(nil))
}
