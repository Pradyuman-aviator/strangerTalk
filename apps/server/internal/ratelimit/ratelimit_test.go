package ratelimit

import (
	"testing"
	"time"
)

func TestBurstIsFreeThenItSlowsDown(t *testing.T) {
	now := time.Now()
	b := New(5, 2, now)
	for i := range 5 {
		if w := b.Take(1, now); w != 0 {
			t.Fatalf("message %d of the burst waited %v", i+1, w)
		}
	}
	if w := b.Take(1, now); w != 500*time.Millisecond {
		t.Fatalf("waited %v, want 500ms at two per second", w)
	}
	if w := b.Take(1, now.Add(10*time.Second)); w != 0 {
		t.Fatalf("still waiting %v after a quiet spell", w)
	}
}
