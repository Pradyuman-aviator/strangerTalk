// Loadtest fills a server with pairs of fake people who text each other, and
// reports how long messages take. It starts its own server in this process, so
// the figures include the cost of the fake people and leave out the internet.
package main

import (
	"flag"
	"fmt"
	"log"
	"math/rand/v2"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"runtime"
	"slices"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/gorilla/websocket"

	"github.com/Pradyuman-aviator/strangerTalk/apps/server/internal/chat"
	"github.com/Pradyuman-aviator/strangerTalk/apps/server/internal/match"
	"github.com/Pradyuman-aviator/strangerTalk/apps/server/internal/report"
)

var padding = strings.Repeat("x", 200) // about the size of an encrypted short message

// Without "anything", which could pair two people from different topics and leave an odd one out.
var topics = slices.DeleteFunc(slices.Clone(chat.Topics), func(t string) bool { return t == match.Anything })

type result struct {
	match         time.Duration
	trips         []time.Duration
	sent, missing uint64
	err           error
}

func main() {
	people := flag.Int("people", 500, "how many fake people")
	length := flag.Duration("for", 10*time.Second, "how long they chat")
	every := flag.Duration("every", time.Second, "how often each person sends")
	target := flag.String("url", "", "test this running site, such as wss://example.com/ws, instead of a server in this process")
	flag.Parse()
	*people -= *people % 2

	dir, err := os.MkdirTemp("", "strangertalk-load-")
	if err != nil {
		log.Fatal(err)
	}
	defer os.RemoveAll(dir)
	store, err := report.Open(filepath.Join(dir, "reports.jsonl"))
	if err != nil {
		log.Fatal(err)
	}
	hub := chat.NewHub(chat.Options{Store: store, MaxPerIP: *people})
	srv := httptest.NewServer(http.HandlerFunc(hub.Serve("")))
	defer srv.Close()
	url := "ws" + strings.TrimPrefix(srv.URL, "http")
	if *target != "" {
		url = *target
	}

	results := make([]result, *people)
	doors := make(chan struct{}, 50) // so many may be connecting at once
	var matched, done sync.WaitGroup
	matched.Add(*people)
	done.Add(*people)
	begin := make(chan struct{})
	for i := range results {
		go func() {
			defer done.Done()
			results[i] = live(url, i, doors, &matched, begin, *length, *every)
		}()
	}
	matched.Wait()
	var mem runtime.MemStats
	runtime.GC()
	runtime.ReadMemStats(&mem)
	close(begin)
	done.Wait()

	var trips, matches []time.Duration
	var sent, missing uint64
	failed := 0
	for _, r := range results {
		if r.err != nil {
			if failed++; failed <= 3 {
				log.Print(r.err)
			}
			continue
		}
		trips = append(trips, r.trips...)
		matches = append(matches, r.match)
		sent += r.sent
		missing += r.missing
	}
	if len(trips) == 0 {
		log.Fatal("nobody got a message")
	}
	fmt.Printf("%d people, %d chats, %d failed\n", *people, *people/2, failed)
	fmt.Printf("find someone:  half within %v, 99%% within %v\n", at(matches, 0.5), at(matches, 0.99))
	fmt.Printf("messages:      %d sent (%.0f a second), %d lost\n", sent, float64(sent)/length.Seconds(), missing)
	fmt.Printf("delivery:      half within %v, 95%% within %v, 99%% within %v, slowest %v\n", at(trips, 0.5), at(trips, 0.95), at(trips, 0.99), at(trips, 1))
	fmt.Printf("memory:        %.0f KB for each person, both ends of the line\n", float64(mem.HeapInuse+mem.StackInuse)/1024/float64(*people))
	if failed > 0 || missing > 0 {
		os.Exit(1)
	}
}

func live(url string, i int, doors chan struct{}, matched *sync.WaitGroup, begin chan struct{}, length, every time.Duration) (r result) {
	in := sync.OnceFunc(matched.Done)
	defer in()
	doors <- struct{}{}
	ws, _, err := websocket.DefaultDialer.Dial(url, nil)
	<-doors
	if err != nil {
		return result{err: err}
	}
	defer ws.Close()
	asked := time.Now()
	ws.WriteJSON(chat.In{Type: "hello", Device: fmt.Sprintf("load-test-%d-%08d", start.UnixNano(), i)})
	ws.WriteJSON(chat.In{Type: "find", Topic: topics[i/2%len(topics)], Lang: "en", Pub: strings.Repeat("A", 87)})
	for {
		var o chat.Out
		ws.SetReadDeadline(time.Now().Add(20 * time.Second))
		if err := ws.ReadJSON(&o); err != nil {
			return result{err: fmt.Errorf("person %d was not matched: %w", i, err)}
		}
		if o.Type == "matched" {
			break
		}
	}
	r.match = time.Since(asked)
	in()

	// Reading starts now, so that pings are answered while the others arrive.
	var acked atomic.Uint64
	var last uint64
	read := make(chan struct{})
	stop := time.Now().Add(time.Minute + length)
	go func() {
		defer close(read)
		ws.SetReadDeadline(stop)
		for {
			var o chat.Out
			if ws.ReadJSON(&o) != nil {
				return
			}
			switch o.Type {
			case "ack":
				acked.Store(o.N)
			case "msg":
				if o.N != last+1 {
					r.missing++ // out of order or skipped
				}
				last = o.N
				stamp, _, _ := strings.Cut(o.CT, ".")
				ns, _ := strconv.ParseInt(stamp, 10, 64)
				r.trips = append(r.trips, time.Since(start.Add(time.Duration(ns))))
			}
		}
	}()
	<-begin
	time.Sleep(rand.N(every)) // real people do not type in step
	for end := time.Now().Add(length); time.Now().Before(end); time.Sleep(every) {
		r.sent++
		ct := strconv.FormatInt(int64(time.Since(start)), 10) + "." + padding
		if err := ws.WriteJSON(chat.In{Type: "msg", N: r.sent, CT: ct, Commit: "load"}); err != nil {
			r.err = err
			break
		}
	}
	time.Sleep(every + 500*time.Millisecond) // let the last ones land
	ws.Close()
	<-read
	r.missing += r.sent - min(r.sent, acked.Load())
	return r
}

var start = time.Now()

// at gives the value below which the given share of the list falls.
func at(list []time.Duration, share float64) time.Duration {
	slices.Sort(list)
	d := list[int(share*float64(len(list)-1))]
	return d.Round(10 * time.Microsecond)
}
