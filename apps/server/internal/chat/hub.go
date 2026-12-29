package chat

import (
	"crypto/rand"
	"crypto/subtle"
	"encoding/json"
	"errors"
	"log"
	mathrand "math/rand/v2"
	"slices"
	"sync"
	"sync/atomic"
	"time"

	"github.com/Pradyuman-aviator/strangerTalk/apps/server/internal/door"
	"github.com/Pradyuman-aviator/strangerTalk/apps/server/internal/franking"
	"github.com/Pradyuman-aviator/strangerTalk/apps/server/internal/match"
	"github.com/Pradyuman-aviator/strangerTalk/apps/server/internal/ratelimit"
	"github.com/Pradyuman-aviator/strangerTalk/apps/server/internal/report"
)

// Hub owns every waiting ticket and live room.
//
// One mutex guards all of it. Each critical section is a few map lookups, so
// the lock is held for microseconds, and "matched with two people at once"
// cannot happen. If it ever shows up in a profile, rooms are independent and
// can be split across shards by room id.
type Hub struct {
	mu      sync.Mutex
	match   *match.Matcher[*Conn]
	rooms   map[string]*Room
	recent  map[string]*Room // ended chats that can still be reported
	conns   map[*Conn]struct{}
	perNet  map[string]int // how many of them each network has
	bans    map[string]ban
	rude    map[string]time.Time            // device -> last time a chat ended over bad words
	reports map[string]map[string]complaint // reported device -> reporter -> complaint

	stamper  *franking.Stamper
	store    *report.Store
	now      func() time.Time
	grace    time.Duration
	patience time.Duration // how long a line may be silent
	maxPerIP int
	maxConns int
	queued   atomic.Int64 // bytes waiting in every send queue

	door  *door.Door
	joins *ratelimit.Book // new connections from each network
	finds *ratelimit.Book // searches from each network
	saves *ratelimit.Book // reports saved from each network
}

type complaint struct {
	at  time.Time
	net string
}

type ban struct {
	until time.Time
	why   string
}

// Room is one chat between two people.
type Room struct {
	id    string
	topic string
	sides [2]*seat
	ended time.Time
}

type seat struct {
	device string
	pub    string
	token  string // proves a reconnecting browser owns this seat
	conn   *Conn  // nil while they are away
	last   uint64 // number of the last message accepted from this seat
	sent   []Out  // their latest messages, still encrypted, for replay
	size   int    // bytes in sent
	told   bool   // they have reported the other person
	proven int    // how many messages in that report were real
	timer  *time.Timer
	photos *ratelimit.Bucket
}

// Options configures a Hub. Zero values give production defaults.
type Options struct {
	Relaxed  bool // development: any two tabs may be matched, repeatedly
	Store    *report.Store
	Now      func() time.Time
	Grace    time.Duration
	MaxPerIP int
	Door     *door.Door
}

func NewHub(o Options) *Hub {
	if o.Now == nil {
		o.Now = time.Now
	}
	if o.Grace == 0 {
		o.Grace = reconnectGrace
	}
	if o.MaxPerIP == 0 {
		o.MaxPerIP = 400 // a whole college can share one address, so this stays high
	}
	if o.Door == nil {
		o.Door = door.New("")
	}
	// Everyone on a network may arrive at once, as they do after a restart. A steady stream may not.
	crowd := float64(o.MaxPerIP)
	return &Hub{
		door:     o.Door,
		joins:    ratelimit.NewBook(crowd, 10),
		finds:    ratelimit.NewBook(crowd, 10),
		saves:    ratelimit.NewBook(60, 1.0/120),
		match:    match.New[*Conn](Topics, o.Relaxed, o.Now),
		rooms:    map[string]*Room{},
		recent:   map[string]*Room{},
		conns:    map[*Conn]struct{}{},
		perNet:   map[string]int{},
		bans:     map[string]ban{},
		rude:     map[string]time.Time{},
		reports:  map[string]map[string]complaint{},
		stamper:  franking.New(),
		store:    o.Store,
		now:      o.Now,
		grace:    o.Grace,
		patience: pongWait,
		maxPerIP: o.MaxPerIP,
		maxConns: max(maxConns, o.MaxPerIP),
	}
}

// Janitor clears out expired records once a minute, for ever.
func (h *Hub) Janitor() {
	for range time.Tick(time.Minute) {
		h.sweep()
		now := time.Now()
		for _, b := range []*ratelimit.Book{h.joins, h.finds, h.saves} {
			b.Sweep(now)
		}
		h.door.Sweep()
	}
}

func (h *Hub) sweep() {
	h.mu.Lock()
	defer h.mu.Unlock()
	now := h.now()
	for id, r := range h.recent {
		if now.Sub(r.ended) > reportWindow {
			delete(h.recent, id)
		}
	}
	for d, b := range h.bans {
		if now.After(b.until) {
			delete(h.bans, d)
		}
	}
	for d, at := range h.rude {
		if now.Sub(at) > 24*time.Hour {
			delete(h.rude, d)
		}
	}
	for d, by := range h.reports {
		for who, c := range by {
			if now.Sub(c.at) > 24*time.Hour {
				delete(by, who)
			}
		}
		if len(by) == 0 {
			delete(h.reports, d)
		}
	}
	h.match.Forget()
}

// Online is how many people are connected.
func (h *Hub) Online() int {
	h.mu.Lock()
	defer h.mu.Unlock()
	return len(h.conns)
}

func (h *Hub) add(c *Conn) bool {
	h.mu.Lock()
	defer h.mu.Unlock()
	if h.perNet[c.net] >= h.maxPerIP || len(h.conns) >= h.maxConns && !h.makeRoom(c.net) {
		return false
	}
	h.perNet[c.net]++
	h.conns[c] = struct{}{}
	return true
}

// makeRoom is for a full server. It drops an idle line of the network that holds
// the most, so that a few networks cannot keep everyone else out. People in a
// chat are never dropped.
func (h *Hub) makeRoom(newcomer string) bool {
	greediest, most := "", h.perNet[newcomer]+1
	for name, n := range h.perNet {
		if n > most {
			greediest, most = name, n
		}
	}
	var idle *Conn
	for c := range h.conns {
		if c.net != greediest || c.room != nil {
			continue
		}
		idle = c
		if c.ticket == nil { // not even waiting for someone: the best one to drop
			break
		}
	}
	if greediest == "" || idle == nil {
		return false
	}
	h.forget(idle)
	idle.close()
	return true
}

func (h *Hub) remove(c *Conn) {
	h.mu.Lock()
	defer h.mu.Unlock()
	h.forget(c)
}

func (h *Hub) forget(c *Conn) {
	if _, ok := h.conns[c]; !ok {
		return
	}
	delete(h.conns, c)
	if h.perNet[c.net]--; h.perNet[c.net] <= 0 {
		delete(h.perNet, c.net)
	}
	h.stopWaiting(c)

	r := c.room
	if r == nil || r.sides[c.side].conn != c {
		return
	}
	// Hold their seat for a while instead of ending the chat.
	s := r.sides[c.side]
	s.conn = nil
	c.room = nil
	r.tell(1-c.side, Out{Type: "peer", State: "away"})
	var t *time.Timer
	t = time.AfterFunc(h.grace, func() {
		h.mu.Lock()
		defer h.mu.Unlock()
		if s.timer == t { // still the same absence
			h.end(r, "dropped", "dropped")
		}
	})
	s.timer = t
}

// handle runs one message from a browser.
func (h *Hub) handle(c *Conn, m *In) {
	if m.Type == "report" {
		h.report(c, m)
		return
	}
	h.mu.Lock()
	defer h.mu.Unlock()

	if m.Type == "hello" {
		if c.device == "" && validID(m.Device) {
			c.device = m.Device
		}
		c.push(Out{Type: "welcome", Online: len(h.conns)})
		return
	}
	if c.device == "" {
		return // nothing else is allowed before hello
	}

	switch m.Type {
	case "find":
		h.find(c, m)
	case "anyone":
		if t := c.ticket; t != nil && !t.Any {
			t.Any = true
			h.seek(c, t)
		}
	case "cancel":
		h.stopWaiting(c)
	case "resume":
		h.resume(c, m)
	default:
		if c.room != nil {
			h.inRoom(c, m)
		}
	}
}

func (h *Hub) find(c *Conn, m *In) {
	if !slices.Contains(Topics, m.Topic) || !slices.Contains(Langs, m.Lang) || len(m.Pub) < 40 || len(m.Pub) > 200 {
		return
	}
	if b, ok := h.bans[c.device]; ok && h.now().Before(b.until) {
		c.push(Out{Type: "banned", Why: b.why, Until: b.until.UnixMilli()})
		return
	}
	if c.room != nil { // matched while they were asking for something else
		h.end(c.room, "you", "left", c.side)
	}
	h.stopWaiting(c)
	h.seek(c, &match.Ticket[*Conn]{Device: c.device, Topic: m.Topic, Lang: m.Lang, Pub: m.Pub, Any: m.Topic == match.Anything, Owner: c})
}

func (h *Hub) seek(c *Conn, t *match.Ticket[*Conn]) {
	p := h.match.Find(t)
	if p == nil {
		c.ticket = t
		c.push(Out{Type: "waiting", Online: len(h.conns)})
		return
	}
	c.ticket, p.Owner.ticket = nil, nil
	h.match.Met(t.Device, p.Device)

	r := &Room{id: randomID(), topic: match.SharedTopic(t, p)}
	q := mathrand.IntN(1000) // the browser turns this into one of its opening questions
	for i, tk := range []*match.Ticket[*Conn]{p, t} {
		r.sides[i] = &seat{device: tk.Device, pub: tk.Pub, token: randomID(), conn: tk.Owner, photos: ratelimit.New(photoBurst, photoRate, h.now())}
		tk.Owner.room, tk.Owner.side = r, i
	}
	h.rooms[r.id] = r
	for i, s := range r.sides {
		s.conn.push(Out{Type: "matched", Room: r.id, Token: s.token, Side: i, Pub: r.sides[1-i].pub, Mine: s.pub, Topic: r.topic, Q: q})
	}
}

func (h *Hub) stopWaiting(c *Conn) {
	if c.ticket != nil {
		h.match.Cancel(c.ticket)
		c.ticket = nil
	}
}

func (h *Hub) inRoom(c *Conn, m *In) {
	r, me := c.room, c.room.sides[c.side]
	switch m.Type {
	case "msg":
		if m.CT == "" || len(m.CT) > maxCipher || len(m.Commit) > 64 {
			return
		}
		if m.N > me.last+1 {
			return // a gap: the browser resends everything unacknowledged, in order
		}
		if m.N <= me.last { // already delivered, the first ack got lost
			c.push(Out{Type: "ack", N: m.N})
			return
		}
		me.last = m.N
		ts := h.now().UnixMilli()
		out := Out{Type: "msg", N: m.N, CT: m.CT, Commit: m.Commit, TS: ts, Stamp: h.stamper.Stamp(r.id, c.side, m.N, ts, m.Commit)}
		me.keep(out)
		r.tell(1-c.side, out)
		c.push(Out{Type: "ack", N: m.N})
	case "photo": // a browser asks before it sends one, because photos use far more data than words
		why := ""
		if !h.door.Spare(c.net) {
			why = "busy"
		} else if !me.photos.Allow(1, h.now()) {
			why = "wait"
		}
		c.push(Out{Type: "photo", Why: why})
	case "typing":
		r.tell(1-c.side, Out{Type: "typing"})
	case "leave":
		h.end(r, "you", "left", c.side)
	case "block":
		h.match.Block(r.sides[0].device, r.sides[1].device)
		h.end(r, "you", "left", c.side)
	case "flag":
		h.flag(c, r, m.Kind)
	}
}

// flag acts on what a browser's own checks found. It carries no chat text.
func (h *Hub) flag(c *Conn, r *Room, kind string) {
	now := h.now()
	switch kind {
	case "minor": // this person said they are under 18
		put(h.bans, c.device, ban{now.Add(30 * 24 * time.Hour), "age"}, maxRemember)
		h.end(r, "age", "safety", c.side)
	case "peer-minor": // the other person did, and their browser did not stop them
		h.end(r, "safety", "safety")
	case "cuss":
		length := 10 * time.Minute
		if at, ok := h.rude[c.device]; ok && now.Sub(at) < 24*time.Hour {
			length = 24 * time.Hour
		}
		put(h.rude, c.device, now, maxRemember)
		put(h.bans, c.device, ban{now.Add(length), "cuss"}, maxRemember)
		h.end(r, "cuss", "safety", c.side)
	}
}

// resume puts a returning browser back in its seat and replays what it missed.
func (h *Hub) resume(c *Conn, m *In) {
	r := h.rooms[m.Room]
	if r == nil || c.room != nil {
		c.push(Out{Type: "ended", Why: "dropped"})
		return
	}
	for i, s := range r.sides {
		if s.device != c.device || subtle.ConstantTimeCompare([]byte(s.token), []byte(m.Token)) != 1 {
			continue
		}
		if s.timer != nil {
			s.timer.Stop()
			s.timer = nil
		}
		if old := s.conn; old != nil { // the old line is dead but has not timed out yet
			old.room = nil
			old.close()
		}
		h.stopWaiting(c)
		s.conn, c.room, c.side = c, r, i
		peer := r.sides[1-i]
		state := "here"
		if peer.conn == nil {
			state = "away"
		}
		c.push(Out{Type: "resumed", Got: s.last, State: state})
		if peer.last > m.Have && (len(peer.sent) == 0 || peer.sent[0].N > m.Have+1) {
			h.end(r, "dropped", "dropped") // too much was missed: better to stop than to hide a hole
			return
		}
		for _, out := range peer.sent {
			if out.N > m.Have {
				c.push(out)
			}
		}
		r.tell(1-i, Out{Type: "peer", State: "back"})
		return
	}
	c.push(Out{Type: "ended", Why: "dropped"})
}

// end closes a room. With a side given, that side is told whySide and the
// other whyOther; without one, both are told whyOther.
func (h *Hub) end(r *Room, whySide, whyOther string, side ...int) {
	if h.rooms[r.id] == nil {
		return
	}
	delete(h.rooms, r.id)
	r.ended = h.now()
	put(h.recent, r.id, r, maxRecent)
	for i, s := range r.sides {
		if s.timer != nil {
			s.timer.Stop()
		}
		why := whyOther
		if len(side) > 0 && side[0] == i {
			why = whySide
		}
		out := Out{Type: "ended", Why: why}
		if b, ok := h.bans[s.device]; ok && h.now().Before(b.until) {
			out.Until = b.until.UnixMilli()
		}
		if s.conn != nil {
			s.conn.push(out)
			s.conn.room = nil
		}
		s.conn, s.sent, s.size = nil, nil, 0
	}
}

// keep remembers a message for replay, dropping the oldest when there are too many.
func (s *seat) keep(o Out) {
	s.sent = append(s.sent, o)
	s.size += len(o.CT)
	for len(s.sent) > replayWindow || s.size > replayBytes {
		s.size -= len(s.sent[0].CT)
		s.sent[0] = Out{} // let go of the text now, not when the slice next grows
		s.sent = s.sent[1:]
	}
}

// put stores a record. A full book loses some other record, so that a flood of
// made-up devices costs a little memory of the past instead of the whole server.
func put[V any](book map[string]V, k string, v V, limit int) {
	if _, ok := book[k]; !ok && len(book) >= limit {
		for old := range book {
			delete(book, old)
			break
		}
	}
	book[k] = v
}

func (r *Room) tell(side int, o Out) {
	if c := r.sides[side].conn; c != nil {
		c.push(o)
	}
}

// report checks the evidence, saves what is genuine and acts on repeat offenders.
func (h *Hub) report(c *Conn, m *In) {
	h.mu.Lock()
	r := h.rooms[m.Room]
	if r == nil {
		r = h.recent[m.Room]
	}
	side := -1
	if r != nil && c.device != "" {
		for i, s := range r.sides {
			if s.device == c.device && subtle.ConstantTimeCompare([]byte(s.token), []byte(m.Token)) == 1 {
				side = 1 - i
			}
		}
	}
	if side < 0 || len(m.Items) > maxReportItems {
		h.mu.Unlock()
		c.push(Out{Type: "reported", Why: "failed"}) // the chat is too old, or the server has restarted
		return
	}
	again := r.sides[1-side].told // the browser asks twice when the answer got lost
	r.sides[1-side].told = true
	proven := r.sides[1-side].proven
	h.mu.Unlock()
	if again {
		c.push(Out{Type: "reported", Count: proven})
		return
	}

	var proof []report.Evidence
	for _, it := range m.Items {
		if h.stamper.Genuine(r.id, side, it) {
			proof = append(proof, report.Evidence{At: time.UnixMilli(it.TS), Text: it.Text})
		}
	}
	accused := r.sides[side].device
	reason := m.Reason
	if !slices.Contains(Reasons, reason) {
		reason = "other"
	}

	h.mu.Lock()
	r.sides[1-side].proven = len(proof)
	if len(proof) > 0 {
		if h.reports[accused] == nil {
			put(h.reports, accused, map[string]complaint{}, maxRemember)
		}
		h.reports[accused][c.device] = complaint{h.now(), c.net}
		if weigh(h.reports[accused]) >= 3 { // three different people in a day
			put(h.bans, accused, ban{h.now().Add(24 * time.Hour), "reports"}, maxRemember)
		}
	}
	h.match.Block(c.device, accused)
	h.end(r, "you", "left", 1-side)
	h.mu.Unlock()

	if h.store != nil {
		err := errTooMany
		if h.saves.Allow(c.net, 1, h.now()) {
			err = h.store.Save(report.Report{At: h.now(), Reason: reason, Reporter: c.device, Accused: accused, Rejected: len(m.Items) - len(proof), Messages: proof})
		}
		if err != nil {
			log.Printf("could not save a report: %v", err)
			h.mu.Lock()
			r.sides[1-side].told = false // let them try again
			h.mu.Unlock()
			c.push(Out{Type: "reported", Why: "failed"})
			return
		}
	}
	c.push(Out{Type: "reported", Count: len(proof)})
}

var errTooMany = errors.New("too many reports from one network")

// weigh counts the people behind some complaints. Anyone can make up devices, but
// not networks, so more devices on a network already seen count half each: one
// angry person cannot get somebody banned alone, and five friends in one hostel
// still can.
func weigh(by map[string]complaint) float64 {
	nets := map[string]bool{}
	for _, c := range by {
		nets[c.net] = true
	}
	return float64(len(nets)) + float64(len(by)-len(nets))/2
}

func randomID() string { return rand.Text() }

func validID(s string) bool { return len(s) >= 16 && len(s) <= 64 }

func encode(o Out) []byte {
	b, err := json.Marshal(o)
	if err != nil {
		panic(err) // Out holds only strings and numbers
	}
	return b
}
