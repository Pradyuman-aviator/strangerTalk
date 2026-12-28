// Package site serves the web app.
package site

import (
	"bytes"
	"compress/gzip"
	"crypto/sha256"
	"embed"
	"encoding/hex"
	"io/fs"
	"mime"
	"net/http"
	"os"
	"path"
	"strings"

	"github.com/Pradyuman-aviator/strangerTalk/apps/server/internal/door"
)

// site serves the page from memory: files are read, compressed and hashed once
// at startup, so a request is one map lookup. A folder is reread every time.
type site struct {
	door  *door.Door
	files fs.FS
	dev   bool
	ready map[string]*asset
}

type asset struct {
	body, zipped []byte
	kind, etag   string
}

const headerSize = 1 << 10 // roughly what an answer weighs besides its body

// The build copies apps/web/dist here before compiling.
//
//go:embed all:dist
var built embed.FS

// New serves the files built into the program, or a folder when one is given.
func New(folder string, d *door.Door) (http.Handler, error) {
	if folder != "" {
		return &site{door: d, files: os.DirFS(folder), dev: true}, nil
	}
	files, err := fs.Sub(built, "dist")
	if err != nil {
		return nil, err
	}
	ready, err := load(files)
	return &site{door: d, files: files, ready: ready}, err
}

func load(files fs.FS) (map[string]*asset, error) {
	out := map[string]*asset{}
	err := fs.WalkDir(files, ".", func(name string, d fs.DirEntry, err error) error {
		if err != nil || d.IsDir() || d.Name() == ".gitkeep" {
			return err
		}
		body, err := fs.ReadFile(files, name)
		if err != nil {
			return err
		}
		sum := sha256.Sum256(body)
		a := &asset{body: body, kind: kindOf(name), etag: `"` + hex.EncodeToString(sum[:8]) + `"`}
		if path.Ext(name) != ".woff2" { // fonts are already compressed
			var buf bytes.Buffer
			z, _ := gzip.NewWriterLevel(&buf, gzip.BestCompression)
			z.Write(body)
			z.Close()
			a.zipped = buf.Bytes()
		}
		out["/"+name] = a
		return nil
	})
	out["/"] = out["/index.html"]
	return out, err
}

// kindOf is spelled out because Windows can have wrong types in its registry.
func kindOf(name string) string {
	switch path.Ext(name) {
	case ".html":
		return "text/html; charset=utf-8"
	case ".css":
		return "text/css; charset=utf-8"
	case ".js":
		return "text/javascript; charset=utf-8"
	case ".svg":
		return "image/svg+xml"
	case ".woff2":
		return "font/woff2"
	}
	return mime.TypeByExtension(path.Ext(name))
}

func (s *site) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	ready := s.ready
	if s.dev {
		if fresh, err := load(s.files); err == nil {
			ready = fresh
		}
	}
	a := ready[r.URL.Path]
	if a == nil {
		http.NotFound(w, r)
		return
	}
	h := w.Header()
	h.Set("Content-Type", a.kind)
	h.Set("ETag", a.etag)
	h.Set("Vary", "Accept-Encoding")
	font := strings.HasSuffix(r.URL.Path, ".woff2")
	if font {
		h.Set("Cache-Control", "public, max-age=31536000, immutable")
	} else {
		h.Set("Cache-Control", "no-cache") // always ask, usually answered with a tiny 304
	}
	if r.Header.Get("If-None-Match") == a.etag {
		w.WriteHeader(http.StatusNotModified) // costs next to nothing, so it is never refused
		return
	}
	body := a.body
	if a.zipped != nil && strings.Contains(r.Header.Get("Accept-Encoding"), "gzip") {
		h.Set("Content-Encoding", "gzip")
		body = a.zipped
	}
	if !s.door.MaySend(s.door.Network(r), len(body)+headerSize, font) {
		h.Del("Content-Encoding")
		h.Del("ETag")
		h.Set("Cache-Control", "no-store")
		h.Set("Retry-After", "600")
		http.Error(w, "Too many downloads right now. Please try again in a few minutes.", http.StatusTooManyRequests)
		return
	}
	w.Write(body)
}
