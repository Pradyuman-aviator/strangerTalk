package franking

import (
	"encoding/base64"
	"strings"
	"testing"
)

func TestOnlyRealMessagesPass(t *testing.T) {
	s := New()
	key := base64.StdEncoding.EncodeToString([]byte(strings.Repeat("k", 32)))
	raw, _ := base64.StdEncoding.DecodeString(key)
	real := Item{N: 3, TS: 1000, Text: "hello", Key: key, Commit: sign(raw, "hello")}
	real.Stamp = s.Stamp("room", 0, real.N, real.TS, real.Commit)

	if !s.Genuine("room", 0, real) {
		t.Fatal("a real message was rejected")
	}

	edited := real
	edited.Text = "something awful"
	recommitted := edited
	recommitted.Commit = sign(raw, edited.Text) // fixes the commit, but the server never stamped it
	moved := real
	moved.TS++
	for name, bad := range map[string]Item{"edited text": edited, "edited text and commit": recommitted, "changed time": moved, "empty": {}} {
		if s.Genuine("room", 0, bad) {
			t.Errorf("%s was accepted", name)
		}
	}
	if s.Genuine("room", 1, real) {
		t.Error("a message was pinned on the wrong person")
	}
	if s.Genuine("other", 0, real) {
		t.Error("a message was moved to another room")
	}
	if New().Genuine("room", 0, real) {
		t.Error("another server's stamp was accepted")
	}
}
