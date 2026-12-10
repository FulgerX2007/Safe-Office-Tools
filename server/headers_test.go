package main

import (
	"net/http"
	"strings"
	"testing"
)

func TestParseHeaders(t *testing.T) {
	rules, err := parseHeaders(testHeaders)
	if err != nil {
		t.Fatal(err)
	}
	if len(rules) != 3 {
		t.Fatalf("got %d rules", len(rules))
	}
	cases := []struct {
		path, cache string
	}{
		{"/", ""},
		{"/index.html", ""},
		{"/sw.js", "no-cache"},
		{"/assets/main-X.js", "public, max-age=31536000, immutable"},
		{"/assets/", "public, max-age=31536000, immutable"},
		{"/assets", ""},
		{"/missing/sw.js", ""},
	}
	for _, c := range cases {
		h := http.Header{}
		rules.apply(h, c.path)
		if got := h.Get("Cache-Control"); got != c.cache {
			t.Errorf("%s: Cache-Control %q, want %q", c.path, got, c.cache)
		}
		if !strings.Contains(h.Get("Content-Security-Policy"), "connect-src 'self'") || h.Get("X-Content-Type-Options") != "nosniff" {
			t.Errorf("%s: security headers missing: %v", c.path, h)
		}
	}
}

func TestParseHeadersRejects(t *testing.T) {
	cases := map[string]string{
		"empty":             "",
		"header first":      "  X-A: b\n",
		"no colon":          "/*\n  X-A b\n",
		"bad name":          "/*\n  X A: b\n",
		"empty value":       "/*\n  X-A:\n",
		"no headers":        "/*\n",
		"placeholder":       "/news/:year\n  X-A: b\n",
		"inner star":        "/a*/b\n  X-A: b\n",
		"star not segment":  "/a*\n  X-A: b\n",
		"query":             "/a?b\n  X-A: b\n",
		"garbage":           "/*\n  X-A: b\nfoo\n",
		"twice in a block":  "/*\n  X-A: b\n  x-a: c\n",
		"conflict all":      "/*\n  X-A: b\n/sw.js\n  X-A: c\n",
		"conflict prefixes": "/a/*\n  X-A: b\n/a/b/*\n  X-A: c\n",
		"conflict exact":    "/a\n  X-A: b\n/a\n  X-A: c\n",
	}
	for name, src := range cases {
		if _, err := parseHeaders(src); err == nil {
			t.Errorf("%s: want an error", name)
		}
	}
	// Disjoint rules may set the same header.
	if _, err := parseHeaders("/a/*\n  X-A: b\n/b/*\n  X-A: c\n/a\n  X-A: d\n"); err != nil {
		t.Errorf("disjoint rules: %v", err)
	}
}
