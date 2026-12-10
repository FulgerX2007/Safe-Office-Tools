//go:build !nosite

package main

import (
	"bytes"
	"context"
	"io"
	"io/fs"
	"net/http"
	"regexp"
	"strings"
	"testing"
)

// The real build (dist/ copied to server/site/): every file verifies against
// SHA256SUMS, has a known type, and gets the headers that _headers promises.
func TestEmbeddedSite(t *testing.T) {
	fsys, err := siteFS()
	if err != nil {
		t.Fatal(err)
	}
	s, err := loadSite(fsys)
	if err != nil {
		t.Fatal(err)
	}
	if len(s.headers) < 3 {
		t.Fatalf("_headers has %d rules", len(s.headers))
	}
	hashed := regexp.MustCompile(`-[A-Za-z0-9_-]{8,}\.[a-z]+$`)
	for name := range s.files {
		r := do(t, s, "GET", "/"+name, map[string]string{"Accept-Encoding": "gzip"})
		if r.StatusCode != 200 {
			t.Errorf("%s: %d", name, r.StatusCode)
			continue
		}
		for _, h := range []string{"Content-Security-Policy", "X-Content-Type-Options", "Referrer-Policy", "Cross-Origin-Opener-Policy", "Permissions-Policy"} {
			if r.Header.Get(h) == "" {
				t.Errorf("%s: no %s", name, h)
			}
		}
		cache := r.Header.Get("Cache-Control")
		switch {
		case strings.HasPrefix(name, "assets/"):
			// immutable is only safe for content-hashed names.
			if !hashed.MatchString(name) {
				t.Errorf("%s: under assets/ without a content hash in its name", name)
			}
			if !strings.Contains(cache, "immutable") {
				t.Errorf("%s: Cache-Control %q", name, cache)
			}
		case name == "sw.js":
			if cache != "no-cache" {
				t.Errorf("sw.js: Cache-Control %q", cache)
			}
		default:
			if cache != "" {
				t.Errorf("%s: unexpected Cache-Control %q", name, cache)
			}
		}
	}
	for name, want := range map[string]string{"index.html": "text/html; charset=utf-8", "sw.js": "text/javascript; charset=utf-8", "manifest.webmanifest": "application/manifest+json"} {
		if got := s.files[name].contentType; got != want {
			t.Errorf("%s: %s", name, got)
		}
	}
	matches, _ := fs.Glob(fsys, "assets/*.mjs")
	if len(matches) == 0 {
		t.Error("no pdf.js worker (.mjs) in assets/")
	}
	if r := do(t, s, "GET", "/_headers", nil); r.StatusCode != http.StatusNotFound {
		t.Errorf("/_headers: %d", r.StatusCode)
	}
}

func TestSumsCommand(t *testing.T) {
	fsys, _ := siteFS()
	want, err := fs.ReadFile(fsys, sumsFile)
	if err != nil {
		t.Fatal(err)
	}
	var out bytes.Buffer
	if got := run(context.Background(), []string{"sums"}, &out, io.Discard); got != 0 || !bytes.Equal(out.Bytes(), want) {
		t.Errorf("sums: exit %d", got)
	}
}
