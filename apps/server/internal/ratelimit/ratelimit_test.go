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

func TestBookKeepsPeopleApart(t *testing.T) {
	now := time.Now()
	b := NewBook(3, 1)
	for range 3 {
		if !b.Allow("a", 1, now) {
			t.Fatal("refused inside the burst")
		}
	}
	if b.Allow("a", 1, now) || !b.Allow("b", 1, now) {
		t.Fatal("a should be refused, b should not")
	}
	b.Spend("a", 1000, now) // a huge debt is forgiven
	if !b.Allow("a", 1, now.Add(time.Second)) {
		t.Fatal("still refused after a pause")
	}
	b.Sweep(now.Add(time.Minute))
	if len(b.buckets) != 0 {
		t.Fatalf("%d names are still remembered", len(b.buckets))
	}
	for i := range maxNames + 100 {
		b.Allow(string(rune(i+1)), 1, now)
	}
	if len(b.buckets) > maxNames {
		t.Fatalf("%d names are remembered", len(b.buckets))
	}
}
