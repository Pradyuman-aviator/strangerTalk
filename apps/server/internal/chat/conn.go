package chat

import (
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"sync"
	"sync/atomic"
	"time"

	"github.com/gorilla/websocket"

	"github.com/Pradyuman-aviator/strangerTalk/apps/server/internal/match"
	"github.com/Pradyuman-aviator/strangerTalk/apps/server/internal/ratelimit"
)

const (
	writeWait = 10 * time.Second
	pongWait  = 25 * time.Second // a dead line is noticed within this
	pingEvery = 10 * time.Second
	sendQueue = 512
	helloWait = 10 * time.Second // a line that says nothing in this time only takes up space
	helloSize = 1 << 10
)

// Conn is one browser tab. Its reader and writer run in their own goroutines,
// because gorilla/websocket allows one of each at a time.
type Conn struct {
	ws   *websocket.Conn
	send chan []byte
	done chan struct{}
	once sync.Once
	net  string // the network it comes from

	queued atomic.Int64  // bytes in send
	total  *atomic.Int64 // bytes in every send queue

	// Guarded by the Hub's lock.
	device string
	ticket *match.Ticket[*Conn]
	room   *Room
	side   int
}

// With CheckOrigin unset, gorilla refuses pages served from any other host.
var up = websocket.Upgrader{ReadBufferSize: 1024, WriteBufferSize: 1024}

// ServeHTTP upgrades a request to a WebSocket and runs it until it closes.
func (h *Hub) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	network := h.door.Network(r)
	if !h.joins.Allow(network, 1, time.Now()) {
		http.Error(w, "too many connections, try again soon", http.StatusTooManyRequests)
		return
	}
	ws, err := up.Upgrade(w, r, nil)
	if err != nil {
		return // Upgrade has already answered with the error
	}
	c := &Conn{ws: ws, send: make(chan []byte, sendQueue), done: make(chan struct{}), net: network, total: &h.queued}
	if !h.add(c) {
		ws.WriteControl(websocket.CloseMessage, websocket.FormatCloseMessage(websocket.CloseTryAgainLater, "busy"), time.Now().Add(writeWait))
		ws.Close()
		return
	}
	go c.write(h)
	c.read(h)
}

func (c *Conn) read(h *Hub) {
	defer func() {
		h.remove(c)
		c.close()
		c.drain()
	}()
	c.ws.SetReadLimit(helloSize)
	c.ws.SetReadDeadline(time.Now().Add(helloWait))
	greeted, partway := false, false
	// Pings and pongs never reach the loop below, so they are counted here.
	control := ratelimit.New(20, 1, time.Now())
	beat := func() error {
		if control.Take(1, time.Now()) > 0 {
			return errFlood
		}
		if greeted && !partway { // no keeping half a message open for ever
			c.ws.SetReadDeadline(time.Now().Add(h.patience))
		}
		return nil
	}
	c.ws.SetPongHandler(func(string) error { return beat() })
	c.ws.SetPingHandler(func(data string) error {
		c.ws.WriteControl(websocket.PongMessage, []byte(data), time.Now().Add(time.Second))
		return beat()
	})

	messages := ratelimit.New(40, 6, time.Now()) // a photo is 18 messages, sent at once
	bulk := ratelimit.New(bulkBurst, bulkRate, time.Now())
	searches := ratelimit.New(15, 0.5, time.Now()) // real people do not skip faster than this for long
	for {
		_, frame, err := c.ws.NextReader()
		if err != nil {
			return
		}
		partway = true
		data, err := io.ReadAll(frame)
		partway = false
		var m In
		if err != nil || json.Unmarshal(data, &m) != nil {
			return // our own page never sends anything else
		}
		if !greeted {
			if m.Type != "hello" || !validID(m.Device) {
				return
			}
			greeted = true
			c.ws.SetReadLimit(maxFrame)
		}

		wait := max(messages.Take(costOf(&m), time.Now()), bulk.Take(float64(len(data)), time.Now()))
		if m.Type == "find" {
			wait = max(wait, searches.Take(1, time.Now()))
		}
		if !c.pause(wait) {
			return
		}
		for h.door.Slow(c.net) || m.Type == "find" && !h.finds.Allow(c.net, 1, time.Now()) {
			if !c.pause(time.Second) {
				return
			}
		}
		c.ws.SetReadDeadline(time.Now().Add(h.patience))
		h.handle(c, &m)
	}
}

var errFlood = errors.New("too many pings")

// costOf makes heavy requests use up more of the limit. Size has a limit of its own.
func costOf(m *In) float64 {
	if m.Type == "find" || m.Type == "report" || m.Type == "resume" {
		return 4
	}
	return 1
}

// pause waits, and says whether the line is still up afterwards.
func (c *Conn) pause(d time.Duration) bool {
	if d <= 0 {
		return true
	}
	select {
	case <-time.After(d):
		return true
	case <-c.done:
		return false
	}
}

func (c *Conn) write(h *Hub) {
	ping := time.NewTicker(pingEvery)
	defer func() {
		ping.Stop()
		c.close()
	}()
	for {
		select {
		case b := <-c.send:
			c.count(-len(b))
			h.door.Spend(c.net, len(b))
			c.ws.SetWriteDeadline(time.Now().Add(writeWait))
			if c.ws.WriteMessage(websocket.TextMessage, b) != nil {
				return
			}
		case <-ping.C:
			c.ws.SetWriteDeadline(time.Now().Add(writeWait))
			if c.ws.WriteMessage(websocket.PingMessage, nil) != nil {
				return
			}
		case <-c.done:
			return
		}
	}
}

// push queues a message without ever blocking the Hub. A browser too slow to
// drain its queue is cut off; it reconnects and is replayed what it missed.
func (c *Conn) push(o Out) {
	b := encode(o)
	mine, all := c.count(len(b))
	if mine > maxQueued || all > allQueued && mine > fairQueued {
		c.count(-len(b))
		c.close()
		return
	}
	select {
	case c.send <- b:
	default:
		c.count(-len(b))
		c.close()
	}
}

func (c *Conn) count(n int) (mine, all int64) {
	return c.queued.Add(int64(n)), c.total.Add(int64(n))
}

// drain gives back the space of messages that will never be sent. It runs after
// the Hub has forgotten c, so nothing new can be queued.
func (c *Conn) drain() {
	for {
		select {
		case b := <-c.send:
			c.count(-len(b))
		default:
			return
		}
	}
}

func (c *Conn) close() {
	c.once.Do(func() {
		close(c.done)
		c.ws.Close()
	})
}
