package chat

import (
	"bufio"
	"fmt"
	"net"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/gorilla/websocket"

	"github.com/Pradyuman-aviator/strangerTalk/apps/server/internal/door"
)

// Each test here is an attack that worked, or could have, before there was a limit for it.

// from starts a server that believes the X-Net header, so that a test can come from any network.
func from(t *testing.T) (*server, func(network string) (*websocket.Conn, int)) {
	s := start(t, time.Minute)
	s.hub.door = door.New("X-Net")
	return s, func(network string) (*websocket.Conn, int) {
		ws, resp, err := websocket.DefaultDialer.Dial(s.url, http.Header{"X-Net": {network}})
		if err != nil {
			if resp == nil {
				t.Fatal(err)
			}
			return nil, resp.StatusCode
		}
		t.Cleanup(func() { ws.Close() })
		return ws, 101
	}
}

func hello(ws *websocket.Conn, device string) error {
	if err := ws.WriteJSON(In{Type: "hello", Device: device + strings.Repeat("-", 16)}); err != nil {
		return err
	}
	ws.SetReadDeadline(time.Now().Add(3 * time.Second))
	var o Out
	return ws.ReadJSON(&o)
}

// closes waits for the server to hang up.
func closes(ws *websocket.Conn, within time.Duration) bool {
	ws.SetReadDeadline(time.Now().Add(within))
	for {
		if _, _, err := ws.ReadMessage(); err != nil {
			e, ok := err.(net.Error)
			return !ok || !e.Timeout()
		}
	}
}

func TestReconnectingInALoopIsRefused(t *testing.T) {
	s, dial := from(t)
	s.hub.joins.Spend("1.1.1.1", 390, time.Now())
	refused := 0
	for range 40 {
		ws, status := dial("1.1.1.1")
		if ws != nil {
			ws.Close()
		} else if status == http.StatusTooManyRequests {
			refused++
		}
	}
	if refused < 20 {
		t.Fatalf("only %d of 40 were refused", refused)
	}
	if ws, _ := dial("2.2.2.2"); ws == nil {
		t.Fatal("somebody else was refused too")
	}
}

func TestAFewNetworksCannotFillTheServer(t *testing.T) {
	s, dial := from(t)
	s.hub.maxConns = 20
	var greedy []*websocket.Conn
	for i := range 20 {
		ws, _ := dial(fmt.Sprintf("9.9.9.%d", i%2))
		if err := hello(ws, fmt.Sprint("greedy-", i)); err != nil {
			t.Fatal(err)
		}
		greedy = append(greedy, ws)
	}
	// Two of them are chatting: those must survive.
	for _, i := range []int{0, 1} {
		greedy[i].WriteJSON(In{Type: "find", Topic: "cp", Lang: "en", Pub: strings.Repeat("P", 88)})
	}
	for _, i := range []int{0, 1} {
		for o := (Out{}); o.Type != "matched"; {
			if err := greedy[i].ReadJSON(&o); err != nil {
				t.Fatal(err)
			}
		}
	}
	for i := range 12 {
		ws, _ := dial(fmt.Sprintf("5.5.5.%d", i))
		if err := hello(ws, fmt.Sprint("honest-", i)); err != nil {
			t.Fatalf("honest visitor %d was kept out: %v", i, err)
		}
	}
	if n := s.hub.Online(); n > 20 {
		t.Fatalf("%d people are connected", n)
	}
	greedy[0].WriteJSON(In{Type: "msg", N: 1, CT: "still here"})
	for o := (Out{}); o.CT != "still here"; {
		if err := greedy[1].ReadJSON(&o); err != nil {
			t.Fatalf("a chat was cut: %v", err)
		}
	}
}

func TestStrangeFirstMessagesAreCutOff(t *testing.T) {
	_, dial := from(t)
	for name, first := range map[string]string{
		"no hello":      `{"type":"find","topic":"cp","lang":"en"}`,
		"short device":  `{"type":"hello","device":"x"}`,
		"not json":      `<xml>`,
		"a big message": `{"type":"hello","device":"` + strings.Repeat("x", 5000) + `"}`,
	} {
		ws, _ := dial("1.1.1.1")
		ws.WriteMessage(websocket.TextMessage, []byte(first))
		if !closes(ws, 2*time.Second) {
			t.Errorf("%s: still connected", name)
		}
	}
}

func TestPingFloodIsCutOff(t *testing.T) {
	_, dial := from(t)
	for _, kind := range []int{websocket.PingMessage, websocket.PongMessage} {
		ws, _ := dial("1.1.1.1")
		if err := hello(ws, "pinger"); err != nil {
			t.Fatal(err)
		}
		for range 200 {
			if ws.WriteControl(kind, []byte("x"), time.Now().Add(time.Second)) != nil {
				break
			}
		}
		if !closes(ws, 2*time.Second) {
			t.Errorf("kind %d: still connected", kind)
		}
	}
}

// A message that is started and never finished must not be kept alive with pings.
func TestHalfAMessageDoesNotStayOpen(t *testing.T) {
	s, dial := from(t)
	s.hub.patience = 2 * time.Second
	ws, _ := dial("1.1.1.1")
	if err := hello(ws, "half"); err != nil {
		t.Fatal(err)
	}
	raw := ws.NetConn()
	raw.Write([]byte{0x01, 0x81, 0, 0, 0, 0, '{'}) // a first piece, with "more to come"
	go func() {
		for range 40 {
			time.Sleep(500 * time.Millisecond)
			if _, err := raw.Write([]byte{0x8a, 0x80, 0, 0, 0, 0}); err != nil { // a pong
				return
			}
		}
	}()
	begin := time.Now()
	if !closes(ws, 5*time.Second) {
		t.Fatalf("still open after %v", time.Since(begin))
	}
}

func TestSearchingInALoopSlowsDown(t *testing.T) {
	_, dial := from(t)
	ws, _ := dial("1.1.1.1")
	if err := hello(ws, "skipper"); err != nil {
		t.Fatal(err)
	}
	for range 60 {
		ws.WriteJSON(In{Type: "find", Topic: "cp", Lang: "en", Pub: strings.Repeat("P", 88)})
	}
	answers := 0
	ws.SetReadDeadline(time.Now().Add(3 * time.Second))
	for {
		var o Out
		if ws.ReadJSON(&o) != nil {
			break
		}
		answers++
	}
	if answers < 5 || answers > 25 {
		t.Fatalf("%d searches got through in 3 seconds", answers)
	}
}

func TestOnePersonCannotGetSomeoneBanned(t *testing.T) {
	at := time.Now()
	many := func(nets ...string) map[string]complaint {
		by := map[string]complaint{}
		for i, n := range nets {
			by[fmt.Sprint("device-", i)] = complaint{at, n}
		}
		return by
	}
	for _, c := range []struct {
		name string
		by   map[string]complaint
		ban  bool
	}{
		{"three people in three places", many("a", "b", "c"), true},
		{"one person clearing their browser", many("a", "a", "a"), false},
		{"wifi and mobile data", many("a", "b", "a"), false},
		{"five friends in one hostel", many("a", "a", "a", "a", "a"), true},
	} {
		if got := weigh(c.by) >= 3; got != c.ban {
			t.Errorf("%s: ban is %v", c.name, got)
		}
	}
}

func TestANetworkOutOfDataIsSlowedNotCut(t *testing.T) {
	s, dial := from(t)
	ws, _ := dial("1.1.1.1")
	if err := hello(ws, "heavy"); err != nil {
		t.Fatal(err)
	}
	s.hub.door.Spend("1.1.1.1", 200<<20)
	ws.WriteJSON(In{Type: "hello", Device: strings.Repeat("h", 20)})
	ws.SetReadDeadline(time.Now().Add(1500 * time.Millisecond))
	if _, _, err := ws.ReadMessage(); err == nil {
		t.Fatal("answered at once")
	} else if e, ok := err.(net.Error); !ok || !e.Timeout() {
		t.Fatalf("cut off: %v", err)
	}
	other, _ := dial("2.2.2.2")
	if err := hello(other, "light"); err != nil {
		t.Fatalf("somebody else was slowed too: %v", err)
	}
}

func TestHeadersOnEveryAnswer(t *testing.T) {
	srv := httptest.NewServer(door.Headers(http.NotFoundHandler()))
	defer srv.Close()
	c, err := net.Dial("tcp", strings.TrimPrefix(srv.URL, "http://"))
	if err != nil {
		t.Fatal(err)
	}
	defer c.Close()
	fmt.Fprintf(c, "GET /nothing HTTP/1.0\r\n\r\n")
	seen := ""
	for lines := bufio.NewScanner(c); lines.Scan(); {
		seen += lines.Text() + "\n"
	}
	for _, want := range []string{"trusted-types 'none'", "frame-ancestors 'none'", "X-Frame-Options: DENY", "nosniff"} {
		if !strings.Contains(seen, want) {
			t.Errorf("%q is missing from:\n%s", want, seen)
		}
	}
}

func TestPhotosStopBeforeWordsDo(t *testing.T) {
	s := start(t, time.Minute)
	a, b := s.pair()
	for i := range photoBurst {
		a.say(In{Type: "photo"})
		if got := a.want("photo"); got.Why != "" {
			t.Fatalf("photo %d: %q", i, got.Why)
		}
	}
	a.say(In{Type: "photo"})
	if got := a.want("photo"); got.Why != "wait" {
		t.Fatalf("one photo too many: %q", got.Why)
	}
	// Someone who skips to a new chat is not the point here; the site running low on data is.
	s.hub.door.Spend("somewhere else", 400<<20)
	b.say(In{Type: "photo"})
	if got := b.want("photo"); got.Why != "busy" {
		t.Fatalf("with little data left: %q", got.Why)
	}
	b.say(In{Type: "msg", N: 1, CT: "words"})
	a.want("msg")
}

func TestSendingDataForEverSlowsDown(t *testing.T) {
	a, _ := start(t, time.Minute).pair()
	big := strings.Repeat("x", maxCipher)
	go func() {
		for n := uint64(1); n <= 400; n++ {
			if a.ws.WriteJSON(In{Type: "msg", N: n, CT: big}) != nil {
				return
			}
		}
	}()
	got := 0
	a.ws.SetReadDeadline(time.Now().Add(3 * time.Second))
	for {
		var o Out
		if a.ws.ReadJSON(&o) != nil {
			break
		}
		if o.Type == "ack" {
			got += maxCipher
		}
	}
	if got < 100<<10 || got > bulkBurst+5*bulkRate {
		t.Fatalf("%d KB got through in 3 seconds", got>>10)
	}
}
