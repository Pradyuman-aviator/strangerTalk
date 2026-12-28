// Package chat pairs strangers and passes their encrypted messages along.
// The server never holds a key, so it can relay a message but not read it.
package chat

import (
	"time"

	"github.com/Pradyuman-aviator/strangerTalk/apps/server/internal/franking"
	"github.com/Pradyuman-aviator/strangerTalk/apps/server/internal/match"
)

const (
	maxCipher      = 8 << 10          // one encrypted message
	maxFrame       = 64 << 10         // the biggest frame we read (a full report)
	replayWindow   = 50               // encrypted messages kept per side, only to survive a dropped connection
	reconnectGrace = 30 * time.Second // how long a seat is held for someone who drops
	reportWindow   = 30 * time.Minute // how long after a chat it can still be reported
	maxReportItems = 20
)

// Topics, Langs and Reasons are the only values a client may send. They must
// match packages/protocol/contract.json, which a test checks.
var (
	Topics  = []string{"cp", "opensource", "music", "movies", "gaming", "college", "life", match.Anything}
	Langs   = []string{"en", "hinglish", "hi"}
	Reasons = []string{"underage", "sexual", "abuse", "spam", "other"}
)

// In is every message a browser can send.
type In struct {
	Type   string          `json:"type"`
	Device string          `json:"device"`
	Topic  string          `json:"topic"`
	Lang   string          `json:"lang"`
	Pub    string          `json:"pub"`
	Room   string          `json:"room"`
	Token  string          `json:"token"`
	N      uint64          `json:"n"`
	Have   uint64          `json:"have"`
	CT     string          `json:"ct"`
	Commit string          `json:"commit"`
	Kind   string          `json:"kind"`
	Reason string          `json:"reason"`
	Items  []franking.Item `json:"items"`
}

// Out is every message the server can send.
type Out struct {
	Type   string `json:"type"`
	Online int    `json:"online,omitempty"`
	Room   string `json:"room,omitempty"`
	Token  string `json:"token,omitempty"`
	Side   int    `json:"side"`
	Pub    string `json:"pub,omitempty"`
	Topic  string `json:"topic,omitempty"`
	Q      int    `json:"q"`
	N      uint64 `json:"n,omitempty"`
	Got    uint64 `json:"got"`
	CT     string `json:"ct,omitempty"`
	Commit string `json:"commit,omitempty"`
	TS     int64  `json:"ts,omitempty"`
	Stamp  string `json:"stamp,omitempty"`
	State  string `json:"state,omitempty"`
	Why    string `json:"why,omitempty"`
	Until  int64  `json:"until,omitempty"`
	Count  int    `json:"count,omitempty"`
}
