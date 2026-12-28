// Package report stores complaints about chats.
package report

import (
	"bufio"
	"encoding/json"
	"errors"
	"io/fs"
	"os"
	"path/filepath"
	"sync"
	"time"
)

const (
	keepReports = 30 * 24 * time.Hour
	maxFile     = 64 << 20 // Prune reads the file into memory, so it must stay small
)

// Report is one complaint. Messages holds only text proven to be real.
type Report struct {
	At       time.Time  `json:"at"`
	Reason   string     `json:"reason"`
	Reporter string     `json:"reporter"`
	Accused  string     `json:"accused"`
	Rejected int        `json:"rejected"` // messages that failed the check: edited or made up
	Messages []Evidence `json:"messages"`
}

type Evidence struct {
	At   time.Time `json:"at"`
	Text string    `json:"text"`
}

// Store appends reports to a file, one JSON object per line.
type Store struct {
	mu   sync.Mutex
	path string
}

// Open opens the file and drops reports that are too old to keep.
func Open(path string) (*Store, error) {
	if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
		return nil, err
	}
	s := &Store{path: path}
	return s, s.Prune(time.Now())
}

func (s *Store) Save(r Report) error {
	line, err := json.Marshal(r)
	if err != nil {
		return err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	f, err := os.OpenFile(s.path, os.O_APPEND|os.O_CREATE|os.O_WRONLY, 0o600)
	if err != nil {
		return err
	}
	if info, err := f.Stat(); err != nil || info.Size() > maxFile {
		return errors.Join(err, f.Close(), errors.New("the report file is full"))
	}
	_, err = f.Write(append(line, '\n'))
	return errors.Join(err, f.Close())
}

// Prune drops reports older than 30 days.
func (s *Store) Prune(now time.Time) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	before := now.Add(-keepReports)
	f, err := os.Open(s.path)
	if errors.Is(err, fs.ErrNotExist) {
		return nil
	}
	if err != nil {
		return err
	}
	var keep []byte
	lines := bufio.NewScanner(f)
	lines.Buffer(nil, 1<<20)
	for lines.Scan() {
		var r Report
		if json.Unmarshal(lines.Bytes(), &r) == nil && r.At.After(before) {
			keep = append(append(keep, lines.Bytes()...), '\n')
		}
	}
	if err := errors.Join(lines.Err(), f.Close()); err != nil {
		return err
	}
	tmp := s.path + ".tmp"
	if err := os.WriteFile(tmp, keep, 0o600); err != nil {
		return err
	}
	return os.Rename(tmp, s.path)
}
