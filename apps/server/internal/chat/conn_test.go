package chat

import (
	"net/http/httptest"
	"testing"
)

func TestClientIP(t *testing.T) {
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
		if got := clientIP(r, header); got != want {
			t.Errorf("header %q: got %s, want %s", header, got, want)
		}
	}
}
