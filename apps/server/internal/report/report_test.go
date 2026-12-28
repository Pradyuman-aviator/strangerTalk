package report

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestOldReportsAreDropped(t *testing.T) {
	path := filepath.Join(t.TempDir(), "reports.jsonl")
	s, err := Open(path)
	if err != nil {
		t.Fatal(err)
	}
	now := time.Now()
	for reason, at := range map[string]time.Time{"old": now.Add(-31 * 24 * time.Hour), "new": now} {
		if err := s.Save(Report{At: at, Reason: reason}); err != nil {
			t.Fatal(err)
		}
	}
	if err := s.Prune(now); err != nil {
		t.Fatal(err)
	}
	got, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(string(got), `"old"`) || !strings.Contains(string(got), `"new"`) {
		t.Fatalf("kept %s", got)
	}
}
