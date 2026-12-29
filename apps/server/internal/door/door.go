// Package door stands between the internet and the rest of the server: it works
// out which network a visitor is on, keeps count of the data each one uses, and
// puts the security headers on every answer.
package door

import (
	"net"
	"net/http"
	"net/netip"
	"strings"
	"time"

	"github.com/Pradyuman-aviator/strangerTalk/apps/server/internal/ratelimit"
)

// The free plan this runs on includes 5 GB of outgoing data a month. Without a
// budget, one person downloading the page in a loop could use up a month of it
// in an afternoon and take the site down until the next one.
const (
	networkBurst = 100 << 20 // one network: a whole college opening the site at once
	networkRate  = 5 << 10
	siteBurst    = 700 << 20 // everyone together
	siteRate     = 2 << 10   // about 5 GB a month
	everyone     = ""        // the name of the site-wide bucket
)

type Door struct {
	header   string
	networks *ratelimit.Book
	site     *ratelimit.Book
}

// New makes a door. Behind a proxy, header names the header that holds the visitor's address.
func New(header string) *Door {
	return &Door{header, ratelimit.NewBook(networkBurst, networkRate), ratelimit.NewBook(siteBurst, siteRate)}
}

// Spend records data sent to a network.
func (d *Door) Spend(network string, bytes int) {
	now := time.Now()
	d.networks.Spend(network, float64(bytes), now)
	d.site.Spend(everyone, float64(bytes), now)
}

// Slow says that a network has used up its data and must wait.
func (d *Door) Slow(network string) bool { return d.networks.Left(network, time.Now()) <= 0 }

// Spare says whether there is plenty of data left. Photos are the first thing to
// stop when there is not, long before words are slowed down.
func (d *Door) Spare(network string) bool {
	now := time.Now()
	return min(d.networks.Left(network, now), d.site.Left(everyone, now)) >= 0.5
}

// MaySend decides about one file. When data runs low, extras such as fonts stop
// first: the page works without them, and they are most of its weight.
func (d *Door) MaySend(network string, bytes int, extra bool) bool {
	now := time.Now()
	left := min(d.networks.Left(network, now), d.site.Left(everyone, now))
	if left <= 0 || extra && left < 0.5 {
		return false
	}
	d.Spend(network, bytes)
	return true
}

// Sweep forgets networks that have not been here for a while.
func (d *Door) Sweep() { d.networks.Sweep(time.Now()) }

// Network names the network a request came from. For IPv6 that is the first half
// of the address and not all of it, because one phone or home owns a whole block
// of addresses and could use a new one for every request.
func (d *Door) Network(r *http.Request) string {
	from := ""
	if d.header != "" {
		// A proxy that adds to a list puts the address it saw at the end.
		// Anything before that was sent by the visitor and can be faked.
		parts := strings.Split(r.Header.Get(d.header), ",")
		from = strings.TrimSpace(parts[len(parts)-1])
	}
	if from == "" {
		from = r.RemoteAddr
		if host, _, err := net.SplitHostPort(from); err == nil {
			from = host
		}
	}
	ip, err := netip.ParseAddr(from)
	if err != nil {
		return from
	}
	ip = ip.Unmap().WithZone("")
	if ip.Is6() {
		block, _ := ip.Prefix(56)
		return block.String()
	}
	return ip.String()
}

var headers = map[string]string{
	// Only our own files may run: injected script is the main way to break encryption in a browser.
	// The two "trusted types" rules make the browser refuse to turn any text into HTML or script at all.
	"Content-Security-Policy":      "default-src 'self'; connect-src 'self'; img-src 'self' data:; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; require-trusted-types-for 'script'; trusted-types 'none'",
	"X-Content-Type-Options":       "nosniff",
	"X-Frame-Options":              "DENY", // nobody may put this page inside theirs and trick people into clicking
	"Referrer-Policy":              "no-referrer",
	"Strict-Transport-Security":    "max-age=31536000", // browsers ignore this on plain http
	"Cross-Origin-Opener-Policy":   "same-origin",
	"Cross-Origin-Resource-Policy": "same-origin",
	"Permissions-Policy":           "camera=(), microphone=(), geolocation=(), payment=(), usb=(), serial=(), bluetooth=(), hid=(), display-capture=()",
}

// Headers puts the security headers on every answer, errors included.
func Headers(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		for k, v := range headers {
			w.Header().Set(k, v)
		}
		next.ServeHTTP(w, r)
	})
}
