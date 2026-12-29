// Package ratelimit slows floods down.
package ratelimit

import (
	"sync"
	"time"
)

// Bucket is a token bucket. It fills at rate per second up to burst.
type Bucket struct {
	tokens, burst, rate float64
	last                time.Time
}

func New(burst, rate float64, now time.Time) *Bucket {
	return &Bucket{tokens: burst, burst: burst, rate: rate, last: now}
}

func (b *Bucket) fill(now time.Time) {
	b.tokens = min(b.burst, b.tokens+now.Sub(b.last).Seconds()*b.rate)
	b.last = now
}

// Take spends cost tokens and returns how long the caller must wait first.
// Waiting, not dropping, means a flood slows its sender down through TCP
// and an honest burst on a bad connection loses nothing.
func (b *Bucket) Take(cost float64, now time.Time) time.Duration {
	b.fill(now)
	b.tokens -= cost
	if b.tokens >= 0 {
		return 0
	}
	return time.Duration(-b.tokens / b.rate * float64(time.Second))
}

// Allow spends cost only if all of it is there.
func (b *Bucket) Allow(cost float64, now time.Time) bool {
	b.fill(now)
	if b.tokens < cost {
		return false
	}
	b.tokens -= cost
	return true
}

// Book holds one bucket for each name, such as a network. Safe for use by many goroutines.
type Book struct {
	mu          sync.Mutex
	buckets     map[string]*Bucket
	burst, rate float64
}

const maxNames = 20_000 // a flood of made-up names must not fill the memory

func NewBook(burst, rate float64) *Book {
	return &Book{buckets: map[string]*Bucket{}, burst: burst, rate: rate}
}

// Allow spends cost if anything is left. The last one may overdraw a little.
func (b *Book) Allow(name string, cost float64, now time.Time) bool {
	b.mu.Lock()
	defer b.mu.Unlock()
	if b.find(name, now).tokens <= 0 {
		return false
	}
	b.spend(name, cost, now)
	return true
}

// Spend records what has been used already, whether or not anything was left.
func (b *Book) Spend(name string, cost float64, now time.Time) {
	b.mu.Lock()
	defer b.mu.Unlock()
	b.spend(name, cost, now)
}

// Left is the part of the burst that is still there: 1 when full, 0 or less when used up.
func (b *Book) Left(name string, now time.Time) float64 {
	b.mu.Lock()
	defer b.mu.Unlock()
	return b.find(name, now).tokens / b.burst
}

// Sweep forgets everyone whose bucket is full again.
func (b *Book) Sweep(now time.Time) {
	b.mu.Lock()
	defer b.mu.Unlock()
	for name, k := range b.buckets {
		if k.fill(now); k.tokens >= b.burst {
			delete(b.buckets, name)
		}
	}
}

func (b *Book) find(name string, now time.Time) *Bucket {
	k := b.buckets[name]
	if k == nil {
		return New(b.burst, b.rate, now) // kept only once something is spent
	}
	k.fill(now)
	return k
}

func (b *Book) spend(name string, cost float64, now time.Time) {
	k := b.find(name, now)
	// A small debt at most, so that nobody is shut out for long after a flood stops.
	k.tokens = max(k.tokens-cost, -b.burst/1000)
	if b.buckets[name] == nil && len(b.buckets) >= maxNames {
		for old := range b.buckets {
			delete(b.buckets, old)
			break
		}
	}
	b.buckets[name] = k
}
