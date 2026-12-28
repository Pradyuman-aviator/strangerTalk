// Package match pairs people who are waiting to talk.
package match

import (
	"container/list"
	"time"
)

// Anything is the topic that matches every other topic.
const Anything = "anything"

const (
	scanLimit  = 20                  // people we look past in one queue before giving up
	neverAgain = 24 * time.Hour      // two people who met are never paired again inside this
	forgetMet  = 30 * 24 * time.Hour // after this we no longer remember that they met
	maxPairs   = 200_000             // when a book is full, some older pair is forgotten early
)

// Ticket is one person waiting for a partner.
type Ticket[T comparable] struct {
	Device string
	Topic  string
	Lang   string
	Pub    string
	Any    bool // will take any topic

	Owner T      // the connection to tell when a partner is found
	spots []spot // where this ticket sits, so leaving a queue is O(1)
}

type spot struct {
	key string
	el  *list.Element
}

// Matcher holds one first-come-first-served queue per language and topic.
// It has no lock of its own: the Hub's lock covers it, which is what makes
// taking two people out of a queue a single step nobody can get between.
type Matcher[T comparable] struct {
	topics  []string
	queues  map[string]*list.List
	met     map[[2]string]time.Time
	blocked map[[2]string]time.Time
	relaxed bool // development only: lets two tabs of one browser meet, again and again
	now     func() time.Time
}

func New[T comparable](topics []string, relaxed bool, now func() time.Time) *Matcher[T] {
	return &Matcher[T]{
		topics:  topics,
		queues:  map[string]*list.List{},
		met:     map[[2]string]time.Time{},
		blocked: map[[2]string]time.Time{},
		relaxed: relaxed,
		now:     now,
	}
}

// Find returns a partner for t, or puts t in line and returns nil.
// The work is bounded by scanLimit, not by how many people are waiting.
func (m *Matcher[T]) Find(t *Ticket[T]) *Ticket[T] {
	m.Cancel(t)
	var again *Ticket[T] // someone met before, more than a day ago: used only if nobody new is free
	for _, key := range m.lookIn(t) {
		q := m.queues[key]
		if q == nil {
			continue
		}
		seen := 0
		for el := q.Front(); el != nil && seen < scanLimit; el = el.Next() {
			seen++
			p := el.Value.(*Ticket[T])
			switch m.history(t, p) {
			case strangers:
				m.Cancel(p)
				return p
			case metLongAgo:
				if again == nil {
					again = p
				}
			}
		}
	}
	if again != nil {
		m.Cancel(again)
		return again
	}
	m.join(t, t.Lang+"|"+t.Topic)
	if t.Any && t.Topic != Anything {
		m.join(t, t.Lang+"|"+Anything)
	}
	return nil
}

// lookIn lists the queues worth searching, best match first.
func (m *Matcher[T]) lookIn(t *Ticket[T]) []string {
	keys := []string{t.Lang + "|" + t.Topic}
	if t.Topic != Anything {
		keys = append(keys, t.Lang+"|"+Anything)
	}
	if t.Any {
		for _, topic := range m.topics {
			if topic != t.Topic && topic != Anything {
				keys = append(keys, t.Lang+"|"+topic)
			}
		}
	}
	return keys
}

func (m *Matcher[T]) join(t *Ticket[T], key string) {
	q := m.queues[key]
	if q == nil {
		q = list.New()
		m.queues[key] = q
	}
	t.spots = append(t.spots, spot{key, q.PushBack(t)})
}

// Cancel takes t out of every queue it is in. Safe to call twice.
func (m *Matcher[T]) Cancel(t *Ticket[T]) {
	for _, s := range t.spots {
		m.queues[s.key].Remove(s.el)
	}
	t.spots = nil
}

type history int

const (
	strangers history = iota
	metLongAgo
	keepApart
)

func (m *Matcher[T]) history(a, b *Ticket[T]) history {
	if a.Owner == b.Owner {
		return keepApart
	}
	if m.relaxed {
		return strangers
	}
	if a.Device == b.Device {
		return keepApart
	}
	k := pair(a.Device, b.Device)
	if _, ok := m.blocked[k]; ok {
		return keepApart
	}
	if at, ok := m.met[k]; ok {
		if m.now().Sub(at) < neverAgain {
			return keepApart
		}
		return metLongAgo
	}
	return strangers
}

// Met records that two people were paired.
func (m *Matcher[T]) Met(a, b string) { remember(m.met, pair(a, b), m.now()) }

// Block keeps two people apart until the record is forgotten.
func (m *Matcher[T]) Block(a, b string) { remember(m.blocked, pair(a, b), m.now()) }

func remember(book map[[2]string]time.Time, k [2]string, now time.Time) {
	if _, ok := book[k]; !ok && len(book) >= maxPairs {
		for old := range book {
			delete(book, old)
			break
		}
	}
	book[k] = now
}

// Forget drops old records so memory does not grow for ever.
func (m *Matcher[T]) Forget() {
	for _, book := range []map[[2]string]time.Time{m.met, m.blocked} {
		for k, at := range book {
			if m.now().Sub(at) > forgetMet {
				delete(book, k)
			}
		}
	}
}

func pair(a, b string) [2]string {
	if a > b {
		a, b = b, a
	}
	return [2]string{a, b}
}

// SharedTopic is what the two will be told they are here to talk about.
func SharedTopic[T comparable](a, b *Ticket[T]) string {
	switch {
	case a.Topic == b.Topic:
		return a.Topic
	case !a.Any:
		return a.Topic
	case !b.Any:
		return b.Topic
	}
	return Anything
}
