package door

import (
	"fmt"
	"net/http/httptest"
	"testing"
)

func TestNetwork(t *testing.T) {
	r := httptest.NewRequest("GET", "/ws", nil)
	r.RemoteAddr = "10.0.0.1:5000"
	r.Header.Set("CF-Connecting-IP", "203.0.113.7")
	r.Header.Set("X-Forwarded-For", "1.2.3.4, 203.0.113.7, 198.51.100.2")
	for header, want := range map[string]string{
		"":                 "10.0.0.1",
		"CF-Connecting-IP": "203.0.113.7",
		"X-Forwarded-For":  "198.51.100.2",
		"X-Real-IP":        "10.0.0.1", // not sent, so fall back to the connection
	} {
		if got := New(header).Network(r); got != want {
			t.Errorf("header %q: got %s, want %s", header, got, want)
		}
	}
	// One phone owns all of these, so they must count as one.
	for from, want := range map[string]string{
		"[2405:201:1:2::1]:1":      "2405:201:1::/56",
		"[2405:201:1:2:9:9:9:9]:1": "2405:201:1::/56",
		"[2405:201:1:3::1]:1":      "2405:201:1::/56",
		"[2405:201:1:1234::1]:1":   "2405:201:1:1200::/56",
		"[::ffff:203.0.113.7]:1":   "203.0.113.7",
		"[fe80::1%eth0]:1":         "fe80::/56",
		"not an address":           "not an address",
	} {
		r.RemoteAddr = from
		if got := New("").Network(r); got != want {
			t.Errorf("%s: got %s, want %s", from, got, want)
		}
	}
}

func TestDownloadingForEverStops(t *testing.T) {
	d := New("")
	total := func(network string, size int, extra bool) (sum int) {
		for range 100_000 {
			if !d.MaySend(network, size, extra) {
				return sum
			}
			sum += size
		}
		t.Fatalf("%s could download for ever", network)
		return 0
	}
	fonts := total("a", 110<<10, true)
	page := total("a", 30<<10, false)
	if fonts < 45<<20 || page < 45<<20 || fonts+page > 101<<20 {
		t.Fatalf("one network got %d MB of fonts, then %d MB of pages", fonts>>20, page>>20)
	}
	if !d.Slow("a") {
		t.Fatal("a network that used up its data is not slowed down")
	}
	if !d.MaySend("b", 110<<10, true) {
		t.Fatal("one network used up the fonts of another")
	}
	// Many networks together stay inside the plan.
	sum := fonts + page
	for i := range 100 {
		sum += total(fmt.Sprint("many-", i), 110<<10, true) + total(fmt.Sprint("many-", i), 30<<10, false)
	}
	if sum > 705<<20 {
		t.Fatalf("a hundred networks took %d MB", sum>>20)
	}
}
