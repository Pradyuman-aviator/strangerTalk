package chat

import (
	"encoding/json"
	"net"
	"net/http"
	"strings"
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
)

// Conn is one browser tab. Its reader and writer run in their own goroutines,
// because gorilla/websocket allows one of each at a time.
type Conn struct {
	ws   *websocket.Conn
	send chan []byte
	done chan struct{}
	once sync.Once
	ip   string

	queued atomic.Int64  // bytes in send
	total  *atomic.Int64 // bytes in every send queue

	// Guarded by the Hub's lock.
	device string
	ticket *match.Ticket[*Conn]
	room   *Room
	side   int
}

// Serve upgrades a request to a WebSocket and runs it until it closes. Behind a
// proxy, ipHeader names the header that holds the visitor's address.
func (h *Hub) Serve(ipHeader string) http.HandlerFunc {
	// With CheckOrigin unset, gorilla refuses pages served from any other host.
	up := websocket.Upgrader{ReadBufferSize: 1024, WriteBufferSize: 1024}
	return func(w http.ResponseWriter, r *http.Request) {
		ws, err := up.Upgrade(w, r, nil)
		if err != nil {
			return // Upgrade has already answered with the error
		}
		c := &Conn{ws: ws, send: make(chan []byte, sendQueue), done: make(chan struct{}), ip: clientIP(r, ipHeader), total: &h.queued}
		if !h.add(c) {
			ws.WriteControl(websocket.CloseMessage, websocket.FormatCloseMessage(websocket.CloseTryAgainLater, "busy"), time.Now().Add(writeWait))
			ws.Close()
			return
		}
		go c.write()
		c.read(h)
	}
}

func (c *Conn) read(h *Hub) {
	defer func() {
		h.remove(c)
		c.close()
		c.drain()
	}()
	c.ws.SetReadLimit(maxFrame)
	c.ws.SetReadDeadline(time.Now().Add(pongWait))
	c.ws.SetPongHandler(func(string) error { return c.ws.SetReadDeadline(time.Now().Add(pongWait)) })
	limit := ratelimit.New(20, 6, time.Now())
	for {
		_, data, err := c.ws.ReadMessage()
		if err != nil {
			return
		}
		var m In
		if json.Unmarshal(data, &m) != nil {
			return // our own page never sends anything else
		}
		cost := 1.0
		if m.Type == "find" || m.Type == "report" {
			cost = 4
		}
		if wait := limit.Take(cost, time.Now()); wait > 0 {
			select {
			case <-time.After(wait):
			case <-c.done:
				return
			}
			c.ws.SetReadDeadline(time.Now().Add(pongWait))
		}
		h.handle(c, &m)
	}
}

func (c *Conn) write() {
	ping := time.NewTicker(pingEvery)
	defer func() {
		ping.Stop()
		c.close()
	}()
	for {
		select {
		case b := <-c.send:
			c.count(-len(b))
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

func clientIP(r *http.Request, header string) string {
	if header != "" {
		// A proxy that adds to a list puts the address it saw at the end.
		// Anything before that was sent by the visitor and can be faked.
		parts := strings.Split(r.Header.Get(header), ",")
		if ip := strings.TrimSpace(parts[len(parts)-1]); ip != "" {
			return ip
		}
	}
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		return r.RemoteAddr
	}
	return host
}
