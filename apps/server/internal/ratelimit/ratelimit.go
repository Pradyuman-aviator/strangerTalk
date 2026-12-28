// Package ratelimit slows floods down without dropping anything.
package ratelimit

import "time"

// Bucket is a token bucket. It fills at rate per second up to burst.
type Bucket struct {
	tokens, burst, rate float64
	last                time.Time
}

func New(burst, rate float64, now time.Time) *Bucket {
	return &Bucket{tokens: burst, burst: burst, rate: rate, last: now}
}

// Take spends cost tokens and returns how long the caller must wait first.
// Waiting, not dropping, means a flood slows its sender down through TCP
// and an honest burst on a bad connection loses nothing.
func (b *Bucket) Take(cost float64, now time.Time) time.Duration {
	b.tokens = min(b.burst, b.tokens+now.Sub(b.last).Seconds()*b.rate)
	b.last = now
	b.tokens -= cost
	if b.tokens >= 0 {
		return 0
	}
	return time.Duration(-b.tokens / b.rate * float64(time.Second))
}
