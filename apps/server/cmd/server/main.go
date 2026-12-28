// Doodle Stranger: text a stranger, end-to-end encrypted, no signup.
package main

import (
	"context"
	"errors"
	"flag"
	"log"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/Pradyuman-aviator/strangerTalk/apps/server/internal/chat"
	"github.com/Pradyuman-aviator/strangerTalk/apps/server/internal/door"
	"github.com/Pradyuman-aviator/strangerTalk/apps/server/internal/report"
	"github.com/Pradyuman-aviator/strangerTalk/apps/server/internal/site"
)

func main() {
	dev := flag.Bool("dev", false, "let two tabs of one browser meet, again and again")
	from := flag.String("web", "", "serve the site from this folder instead of the copy built into the program")
	ipHeader := flag.String("ip-header", "", "header in which the proxy in front of this server puts the visitor's address, such as CF-Connecting-IP")
	addr := flag.String("addr", "", "address to listen on (default 127.0.0.1:8090, or :$PORT when PORT is set)")
	data := flag.String("data", "data", "folder for reports")
	flag.Parse()

	if *addr == "" {
		*addr = "127.0.0.1:8090"
		if p := os.Getenv("PORT"); p != "" {
			*addr = ":" + p
		}
	}
	store, err := report.Open(*data + "/reports.jsonl")
	if err != nil {
		log.Fatalf("reports: %v", err)
	}
	entry := door.New(*ipHeader)
	hub := chat.NewHub(chat.Options{Relaxed: *dev, Store: store, Door: entry})
	go hub.Janitor()
	go func() {
		for now := range time.Tick(24 * time.Hour) {
			if err := store.Prune(now); err != nil {
				log.Printf("could not clear old reports: %v", err)
			}
		}
	}()

	pages, err := site.New(*from, entry)
	if err != nil {
		log.Fatalf("site: %v", err)
	}

	mux := http.NewServeMux()
	mux.Handle("GET /ws", hub)
	mux.HandleFunc("GET /healthz", func(w http.ResponseWriter, _ *http.Request) { w.Write([]byte("ok\n")) })
	mux.Handle("GET /", pages)

	srv := &http.Server{Addr: *addr, Handler: door.Headers(mux), ReadHeaderTimeout: 5 * time.Second, ReadTimeout: 10 * time.Second, WriteTimeout: 30 * time.Second, IdleTimeout: time.Minute, MaxHeaderBytes: 16 << 10}
	stop, cancel := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer cancel()
	go func() {
		<-stop.Done()
		ctx, done := context.WithTimeout(context.Background(), 3*time.Second)
		defer done()
		srv.Shutdown(ctx)
	}()

	log.Printf("Doodle Stranger is on http://%s (dev=%v)", *addr, *dev)
	if err := srv.ListenAndServe(); !errors.Is(err, http.ErrServerClosed) {
		log.Fatal(err)
	}
}
