package chat

import (
	"fmt"
	"math/rand/v2"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/gorilla/websocket"

	"github.com/Pradyuman-aviator/strangerTalk/apps/server/internal/ratelimit"
)

// These tests are about people, phones and networks behaving badly.

func TestTooMuchMissedEndsTheChat(t *testing.T) {
	s := start(t, time.Minute)
	a, b := s.pair()
	b.ws.Close()
	a.want("peer")
	big := strings.Repeat("x", 6<<10)
	for n := uint64(1); n <= 14; n++ { // more than is kept for replay
		a.say(In{Type: "msg", N: n, CT: big})
		a.want("ack")
	}
	again := s.join("b")
	again.say(In{Type: "resume", Room: b.room, Token: b.token})
	again.want("resumed")
	if got := again.want("ended"); got.Why != "dropped" { // never a chat with a silent hole in it
		t.Fatalf("got %+v", got)
	}
	a.want("ended")
}

func TestAskingAgainLeavesTheOldChat(t *testing.T) {
	a, b := start(t, time.Minute).pair()
	a.find("music")
	if got := a.want("ended"); got.Why != "you" {
		t.Fatalf("got %+v", got)
	}
	a.want("waiting")
	b.want("ended")
}

func TestOneReportForEachChat(t *testing.T) {
	s := start(t, time.Minute)
	_, b := s.pair()
	for i := range 5 {
		b.say(In{Type: "report", Room: b.room, Token: b.token, Reason: "spam"})
		if i == 0 {
			b.want("ended")
		}
		if got := b.want("reported"); got.Why != "" {
			t.Fatalf("got %+v", got)
		}
	}
	saved, _ := os.ReadFile(filepath.Join(s.dir, "reports.jsonl"))
	if n := strings.Count(string(saved), "\n"); n != 1 {
		t.Fatalf("saved %d reports, want 1", n)
	}
	b.say(In{Type: "report", Room: "unknown", Token: b.token})
	if got := b.want("reported"); got.Why != "failed" {
		t.Fatalf("got %+v", got)
	}
}

func TestSomeoneWhoNeverReadsIsCutOff(t *testing.T) {
	s := start(t, 50*time.Millisecond)
	_, b := s.pair() // b stops reading here
	var c *Conn
	s.hub.mu.Lock()
	for x := range s.hub.conns {
		if x.device == b.device {
			c = x
		}
	}
	s.hub.mu.Unlock()
	for range 20_000 {
		// Like the server itself: only with the lock, and only while c is known.
		s.hub.mu.Lock()
		if _, ok := s.hub.conns[c]; ok {
			c.push(Out{Type: "msg", CT: strings.Repeat("x", 8<<10)})
		}
		s.hub.mu.Unlock()
		if n := c.queued.Load(); n > maxQueued {
			t.Fatalf("%d bytes are waiting", n)
		}
	}
	select {
	case <-c.done:
	default:
		t.Fatal("still connected")
	}
	s.empty()
}

// empty waits until everyone is gone and checks that nothing was left behind.
func (s *server) empty() {
	s.t.Helper()
	for range 100 {
		s.hub.mu.Lock()
		for c := range s.hub.conns {
			c.ws.Close()
		}
		left := fmt.Sprint(len(s.hub.conns), len(s.hub.perNet), len(s.hub.rooms), s.hub.queued.Load())
		s.hub.mu.Unlock()
		if left == "0 0 0 0" {
			return
		}
		time.Sleep(50 * time.Millisecond)
	}
	s.t.Fatalf("left behind: %d people, %d networks, %d rooms, %d bytes", len(s.hub.conns), len(s.hub.perNet), len(s.hub.rooms), s.hub.queued.Load())
}

func TestFullBooksStayFull(t *testing.T) {
	book := map[string]int{}
	for i := range 50 {
		put(book, fmt.Sprint(i), i, 10)
	}
	if put(book, "49", 7, 10); len(book) != 10 || book["49"] != 7 {
		t.Fatalf("got %v", book)
	}
}

func TestLimitForEveryone(t *testing.T) {
	s := start(t, time.Minute)
	s.hub.maxConns = 1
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

// Many browsers do random things at once, valid or not, and vanish mid-way.
// Afterwards the server must still work and hold nothing for them.
func TestChaos(t *testing.T) {
	s := start(t, 50*time.Millisecond)
	s.hub.joins = ratelimit.NewBook(1e6, 1e6) // everyone here shares one address
	s.hub.finds = ratelimit.NewBook(1e6, 1e6)
	stop := time.Now().Add(3 * time.Second)
	var wg sync.WaitGroup
	for i := range 80 {
		wg.Go(func() {
			r := rand.New(rand.NewPCG(1, uint64(i)))
			device := fmt.Sprintf("chaos-device-%08d", i)
			var room, token string
			for time.Now().Before(stop) {
				ws, _, err := websocket.DefaultDialer.Dial(s.url, nil)
				if err != nil {
					continue
				}
				var mu sync.Mutex
				go func() {
					for {
						var o Out
						if ws.ReadJSON(&o) != nil {
							return
						}
						if o.Type == "matched" {
							mu.Lock()
							room, token = o.Room, o.Token
							mu.Unlock()
						}
					}
				}()
				ws.WriteJSON(In{Type: "hello", Device: device})
				for n := range uint64(r.IntN(30)) {
					mu.Lock()
					m := In{Room: room, Token: token, N: n, Have: r.Uint64N(5), Topic: Topics[r.IntN(len(Topics))], Lang: "en", Pub: strings.Repeat("P", 88), CT: "text", Reason: "spam", Kind: []string{"minor", "peer-minor", "cuss", "?"}[r.IntN(4)]}
					mu.Unlock()
					m.Type = []string{"find", "find", "find", "msg", "msg", "msg", "typing", "anyone", "cancel", "resume", "leave", "block", "report", "hello", "", "flag"}[r.IntN(16)]
					if m.Type == "flag" && r.IntN(4) > 0 {
						continue // flags ban, and a crowd of banned people tests nothing
					}
					if r.IntN(60) == 0 {
						ws.WriteMessage(websocket.TextMessage, []byte(`{"type":"msg","n":-1`))
						break
					}
					if ws.WriteJSON(m) != nil {
						break
					}
				}
				ws.Close()
			}
		})
	}
	wg.Wait()
	s.empty()
	a, b := s.join("after-1"), s.join("after-2")
	a.find("cp")
	a.want("waiting")
	b.find("cp")
	a.matched()
	b.matched()
}
