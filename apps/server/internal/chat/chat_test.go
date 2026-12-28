package chat

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/gorilla/websocket"

	"github.com/Pradyuman-aviator/strangerTalk/apps/server/internal/franking"
	"github.com/Pradyuman-aviator/strangerTalk/apps/server/internal/report"
)

// These tests use real WebSocket connections to a real server.

type server struct {
	t   *testing.T
	hub *Hub
	url string
	dir string
}

func start(t *testing.T, grace time.Duration) *server {
	dir := t.TempDir()
	store, err := report.Open(filepath.Join(dir, "reports.jsonl"))
	if err != nil {
		t.Fatal(err)
	}
	hub := NewHub(Options{Grace: grace, Store: store})
	srv := httptest.NewServer(hub.Serve(false))
	t.Cleanup(srv.Close)
	return &server{t, hub, "ws" + strings.TrimPrefix(srv.URL, "http"), dir}
}

type person struct {
	t           *testing.T
	ws          *websocket.Conn
	device      string
	room, token string
}

func (s *server) join(device string) *person {
	s.t.Helper()
	ws, _, err := websocket.DefaultDialer.Dial(s.url, nil)
	if err != nil {
		s.t.Fatal(err)
	}
	s.t.Cleanup(func() { ws.Close() })
	p := &person{t: s.t, ws: ws, device: device + strings.Repeat("-", 16)}
	p.say(In{Type: "hello", Device: p.device})
	p.want("welcome")
	return p
}

func (p *person) say(m In) {
	p.t.Helper()
	if err := p.ws.WriteJSON(m); err != nil {
		p.t.Fatal(err)
	}
}

func (p *person) want(kind string) Out {
	p.t.Helper()
	p.ws.SetReadDeadline(time.Now().Add(3 * time.Second))
	var o Out
	if err := p.ws.ReadJSON(&o); err != nil {
		p.t.Fatalf("waiting for %q: %v", kind, err)
	}
	if o.Type != kind {
		p.t.Fatalf("got %+v, want %q", o, kind)
	}
	return o
}

func (p *person) find(topic string) {
	p.say(In{Type: "find", Topic: topic, Lang: "en", Pub: strings.Repeat("P", 88)})
}

func (p *person) matched() Out {
	p.t.Helper()
	o := p.want("matched")
	p.room, p.token = o.Room, o.Token
	return o
}

func (s *server) pair() (a, b *person) {
	s.t.Helper()
	a, b = s.join("a"), s.join("b")
	a.find("cp")
	a.want("waiting")
	b.find("cp")
	a.matched()
	b.matched()
	return a, b
}

func TestMessagesArriveOnceAndInOrder(t *testing.T) {
	a, b := start(t, time.Minute).pair()
	a.say(In{Type: "msg", N: 1, CT: "one"})
	a.want("ack")
	a.say(In{Type: "msg", N: 1, CT: "one"}) // the browser never saw the ack, so it sends again
	a.want("ack")
	a.say(In{Type: "msg", N: 3, CT: "three"}) // two went missing: refuse, wait for a resend
	a.say(In{Type: "msg", N: 2, CT: "two"})
	if got := a.want("ack"); got.N != 2 {
		t.Fatalf("acknowledged %d, want 2", got.N)
	}
	if got := b.want("msg"); got.CT != "one" {
		t.Fatalf("got %q first", got.CT)
	}
	if got := b.want("msg"); got.CT != "two" {
		t.Fatalf("got %q second", got.CT)
	}
}

func TestReconnectReplaysWhatWasMissed(t *testing.T) {
	s := start(t, time.Minute)
	a, b := s.pair()
	a.say(In{Type: "msg", N: 1, CT: "seen"})
	b.want("msg")
	a.want("ack")
	b.ws.Close()
	if got := a.want("peer"); got.State != "away" {
		t.Fatalf("got %+v", got)
	}
	a.say(In{Type: "msg", N: 2, CT: "missed"})
	a.want("ack")

	thief := s.join("b")
	thief.say(In{Type: "resume", Room: b.room, Token: "guess"})
	thief.want("ended")

	again := s.join("b")
	again.say(In{Type: "resume", Room: b.room, Token: b.token, Have: 1})
	again.want("resumed")
	if got := again.want("msg"); got.CT != "missed" {
		t.Fatalf("replayed %q", got.CT)
	}
	if got := a.want("peer"); got.State != "back" {
		t.Fatalf("got %+v", got)
	}
}

func TestChatEndsWhenSomeoneDoesNotComeBack(t *testing.T) {
	a, b := start(t, 50*time.Millisecond).pair()
	b.ws.Close()
	a.want("peer")
	if got := a.want("ended"); got.Why != "dropped" {
		t.Fatalf("got %+v", got)
	}
}

func TestLeaveThenNotMatchedAgain(t *testing.T) {
	a, b := start(t, time.Minute).pair()
	a.say(In{Type: "leave"})
	if got := a.want("ended"); got.Why != "you" {
		t.Fatalf("got %+v", got)
	}
	if got := b.want("ended"); got.Why != "left" {
		t.Fatalf("got %+v", got)
	}
	a.find("cp")
	a.want("waiting")
	b.find("cp")
	b.want("waiting")
}

func TestSafetyFlags(t *testing.T) {
	for _, tc := range []struct {
		kind, mine string
		atLeast    time.Duration
	}{{"minor", "age", 29 * 24 * time.Hour}, {"cuss", "cuss", 9 * time.Minute}} {
		t.Run(tc.kind, func(t *testing.T) {
			a, b := start(t, time.Minute).pair()
			a.say(In{Type: "flag", Kind: tc.kind})
			got := a.want("ended")
			if got.Why != tc.mine || time.Until(time.UnixMilli(got.Until)) < tc.atLeast {
				t.Fatalf("got %+v", got)
			}
			// The other person is not told the reason, and is free to carry on.
			if other := b.want("ended"); other.Why != "safety" || other.Until != 0 {
				t.Fatalf("other side got %+v", other)
			}
			a.find("cp")
			a.want("banned")
			b.find("cp")
			b.want("waiting")
		})
	}
}

func TestReportKeepsOnlyRealMessages(t *testing.T) {
	s := start(t, time.Minute)
	a, b := s.pair()
	key := []byte(strings.Repeat("k", 32))
	h := hmac.New(sha256.New, key)
	h.Write([]byte("real words"))
	commit := base64.StdEncoding.EncodeToString(h.Sum(nil))
	a.say(In{Type: "msg", N: 1, CT: "x", Commit: commit})
	m := b.want("msg")

	real := franking.Item{N: m.N, TS: m.TS, Text: "real words", Key: base64.StdEncoding.EncodeToString(key), Commit: commit, Stamp: m.Stamp}
	fake := real
	fake.Text = "made up"
	b.say(In{Type: "report", Room: b.room, Token: b.token, Reason: "abuse", Items: []franking.Item{real, fake}})
	b.want("ended")
	if got := b.want("reported"); got.Count != 1 {
		t.Fatalf("accepted %d messages, want 1", got.Count)
	}
	saved, err := os.ReadFile(filepath.Join(s.dir, "reports.jsonl"))
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(string(saved), "real words") || strings.Contains(string(saved), "made up") {
		t.Fatalf("saved %s", saved)
	}
}

func TestOtherWebsitesCannotConnect(t *testing.T) {
	s := start(t, time.Minute)
	_, resp, err := websocket.DefaultDialer.Dial(s.url, http.Header{"Origin": {"https://evil.example"}})
	if err == nil || resp == nil || resp.StatusCode != http.StatusForbidden {
		t.Fatalf("connection from another site was not refused: %v", err)
	}
}

func TestLimitsPerAddress(t *testing.T) {
	s := start(t, time.Minute)
	s.hub.maxPerIP = 1
	s.join("a")
	ws, _, err := websocket.DefaultDialer.Dial(s.url, nil)
	if err != nil {
		t.Fatal(err)
	}
	defer ws.Close()
	ws.SetReadDeadline(time.Now().Add(3 * time.Second))
	if _, _, err := ws.ReadMessage(); !websocket.IsCloseError(err, websocket.CloseTryAgainLater) {
		t.Fatalf("got %v", err)
	}
}

// The browser and the server must agree on these lists.
func TestMatchesTheSharedContract(t *testing.T) {
	raw, err := os.ReadFile("../../../../packages/protocol/contract.json")
	if err != nil {
		t.Fatal(err)
	}
	var c struct{ Topics, Langs, Reasons []string }
	if err := json.Unmarshal(raw, &c); err != nil {
		t.Fatal(err)
	}
	if !slices.Equal(c.Topics, Topics) || !slices.Equal(c.Langs, Langs) || !slices.Equal(c.Reasons, Reasons) {
		t.Fatalf("contract.json %+v differs from protocol.go", c)
	}
}
