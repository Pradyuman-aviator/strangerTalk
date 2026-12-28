package match

import (
	"strconv"
	"testing"
	"time"
)

type world struct {
	*Matcher[int]
	clock time.Time
	next  int
}

func newWorld() *world {
	w := &world{clock: time.Date(2027, 1, 1, 0, 0, 0, 0, time.UTC)}
	w.Matcher = New[int]([]string{"cp", "music", Anything}, false, func() time.Time { return w.clock })
	return w
}

func (w *world) ticket(device, topic, lang string) *Ticket[int] {
	w.next++
	return &Ticket[int]{Device: device, Topic: topic, Lang: lang, Any: topic == Anything, Owner: w.next}
}

func TestSameTopicFirstComeFirstServed(t *testing.T) {
	w := newWorld()
	a, b := w.ticket("a", "cp", "en"), w.ticket("b", "cp", "en")
	w.Find(a)
	w.Met("a", "b") // so b waits as well
	if w.Find(b) != nil {
		t.Fatal("two people who just met were paired again")
	}
	if got := w.Find(w.ticket("c", "cp", "en")); got != a {
		t.Fatalf("got %v, want the person who waited longest", got)
	}
}

func TestDifferentTopicOrLanguageWaits(t *testing.T) {
	w := newWorld()
	w.Find(w.ticket("a", "cp", "en"))
	if w.Find(w.ticket("b", "music", "en")) != nil {
		t.Error("matched across topics")
	}
	if w.Find(w.ticket("c", "cp", "hi")) != nil {
		t.Error("matched across languages")
	}
}

func TestAnythingMeetsAnyTopicBothWays(t *testing.T) {
	w := newWorld()
	cp := w.ticket("a", "cp", "en")
	w.Find(cp)
	open := w.ticket("b", Anything, "en")
	if w.Find(open) != cp {
		t.Error("someone open to anything did not meet a waiting cp fan")
	}
	if got := SharedTopic(open, cp); got != "cp" {
		t.Errorf("shared topic = %q, want cp", got)
	}
	open = w.ticket("c", Anything, "en")
	w.Find(open)
	if w.Find(w.ticket("d", "music", "en")) != open {
		t.Error("a music fan did not meet someone waiting for anything")
	}
}

func TestWideningWhileWaitingLeavesNoCopyBehind(t *testing.T) {
	w := newWorld()
	a := w.ticket("a", "cp", "en")
	w.Find(a)
	a.Any = true
	if w.Find(a) != nil {
		t.Fatal("matched with nobody around")
	}
	if w.Find(w.ticket("b", "music", "en")) != a {
		t.Fatal("widened ticket was not found")
	}
	if w.Find(w.ticket("c", "cp", "en")) != nil {
		t.Fatal("one person was matched with two people")
	}
}

func TestSkippedPeople(t *testing.T) {
	w := newWorld()
	w.Met("a", "b")
	a := w.ticket("a", "cp", "en")
	w.Find(a)
	w.clock = w.clock.Add(23 * time.Hour)
	b := w.ticket("b", "cp", "en")
	if w.Find(b) != nil {
		t.Fatal("met again on the same day")
	}
	w.Cancel(b)

	w.clock = w.clock.Add(2 * time.Hour)
	fresh := w.ticket("c", "cp", "en")
	w.Met("a", "c")
	w.Find(fresh) // waits behind a, because they just met
	if w.Find(b) != fresh {
		t.Fatal("chose someone met before while a new person was free")
	}
	if w.Find(b) != a {
		t.Fatal("after a day, with nobody else free, they should meet")
	}
}

func TestBlockedPeopleNeverMeet(t *testing.T) {
	w := newWorld()
	w.Block("b", "a")
	w.Find(w.ticket("a", "cp", "en"))
	w.clock = w.clock.Add(20 * 24 * time.Hour)
	if w.Find(w.ticket("b", "cp", "en")) != nil {
		t.Fatal("blocked pair was matched")
	}
}

func TestSameBrowserNeverMeetsItself(t *testing.T) {
	w := newWorld()
	w.Find(w.ticket("a", "cp", "en"))
	if w.Find(w.ticket("a", "cp", "en")) != nil {
		t.Fatal("two tabs of one browser were matched")
	}
}

// The point of the queues: finding a partner costs the same with 100 or 100,000 waiting.
func BenchmarkFind(b *testing.B) {
	for _, waiting := range []int{100, 100_000} {
		b.Run(strconv.Itoa(waiting), func(b *testing.B) {
			w := newWorld()
			for i := range waiting {
				d := "w" + strconv.Itoa(i)
				tk := w.ticket(d, "cp", "en")
				w.join(tk, "en|cp")
			}
			b.ResetTimer()
			for i := range b.N {
				me := w.ticket("me"+strconv.Itoa(i), "cp", "en")
				p := w.Find(me)
				w.join(p, "en|cp")
			}
		})
	}
}
