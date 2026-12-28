package chat

import (
	"encoding/json"
	"net"
	"net/http"
	"strings"
	"sync"
	"time"

	"github.com/gorilla/websocket"

	"github.com/Pradyuman-aviator/strangerTalk/apps/server/internal/match"
	"github.com/Pradyuman-aviator/strangerTalk/apps/server/internal/ratelimit"
)

const (
	writeWait = 10 * time.Second
	pongWait  = 25 * time.Second // a dead line is noticed within this
	pingEvery = 10 * time.Second
	sendQueue = 128
)

// Conn is one browser tab. Its reader and writer run in their own goroutines,
// because gorilla/websocket allows one of each at a time.
type Conn struct {
	ws   *websocket.Conn
	send chan []byte
	done chan struct{}
	once sync.Once
	ip   string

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
		c := &Conn{ws: ws, send: make(chan []byte, sendQueue), done: make(chan struct{}), ip: clientIP(r, ipHeader)}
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
	select {
	case c.send <- encode(o):
	default:
		c.close()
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
