package main

import (
	"compress/gzip"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func do(t *testing.T, s *site, method, path string, hdr map[string]string) *http.Response {
	t.Helper()
	req := httptest.NewRequest(method, "http://x"+path, nil)
	if strings.Contains(path, "%") || strings.Contains(path, "\\") {
		req.URL.Path = path // keep the raw form the client sent
		req.URL.RawPath = ""
	}
	for k, v := range hdr {
		req.Header.Set(k, v)
	}
	rec := httptest.NewRecorder()
	s.ServeHTTP(rec, req)
	return rec.Result()
}

func body(t *testing.T, r *http.Response) string {
	t.Helper()
	b, err := io.ReadAll(r.Body)
	if err != nil {
		t.Fatal(err)
	}
	return string(b)
}

func assertSecurity(t *testing.T, r *http.Response, what string) {
	t.Helper()
	if !strings.Contains(r.Header.Get("Content-Security-Policy"), "connect-src 'self'") ||
		r.Header.Get("X-Content-Type-Options") != "nosniff" ||
		r.Header.Get("Cross-Origin-Opener-Policy") != "same-origin" {
		t.Errorf("%s: security headers missing: %v", what, r.Header)
	}
	if r.Header.Get("Server") != "" {
		t.Errorf("%s: Server header sent", what)
	}
}

func TestServeFiles(t *testing.T) {
	s := mustSite(t, defaultFiles())
	cases := []struct {
		path, ctype, cache, body string
	}{
		{"/", "text/html; charset=utf-8", "", defaultFiles()["index.html"]},
		{"/index.html", "text/html; charset=utf-8", "", defaultFiles()["index.html"]},
		{"/sw.js", "text/javascript; charset=utf-8", "no-cache", bigJS},
		{"/assets/w-AbCd1234.mjs", "text/javascript; charset=utf-8", "public, max-age=31536000, immutable", "export {}"},
		{"/pdfjs/wasm/x.wasm", "application/wasm", "", "\x00asm"},
		{"/pdfjs/cmaps/LICENSE", "text/plain; charset=utf-8", "", "license"},
	}
	for _, c := range cases {
		r := do(t, s, "GET", c.path, nil)
		if r.StatusCode != 200 {
			t.Errorf("%s: status %d", c.path, r.StatusCode)
			continue
		}
		assertSecurity(t, r, c.path)
		if got := r.Header.Get("Content-Type"); got != c.ctype {
			t.Errorf("%s: Content-Type %q", c.path, got)
		}
		if got := r.Header.Get("Cache-Control"); got != c.cache {
			t.Errorf("%s: Cache-Control %q", c.path, got)
		}
		if r.Header.Get("ETag") == "" || r.Header.Get("Last-Modified") != "" {
			t.Errorf("%s: want ETag and no Last-Modified: %v", c.path, r.Header)
		}
		if got := body(t, r); got != c.body {
			t.Errorf("%s: body %q", c.path, got)
		}
	}
	if got := body(t, do(t, s, "GET", "/SHA256SUMS", nil)); !strings.Contains(got, "  index.html\n") {
		t.Errorf("SHA256SUMS: %q", got)
	}
}

func TestNotFound(t *testing.T) {
	s := mustSite(t, defaultFiles())
	for _, p := range []string{
		"/_headers", "/missing.js", "/assets", "/assets/", "/pdfjs/",
		"/../index.html", "/assets/../index.html", "//index.html", "/./index.html",
		"/assets\\main-AbCd1234.js", "/index.html/", "/%2e%2e/index.html",
	} {
		r := do(t, s, "GET", p, nil)
		if r.StatusCode != 404 {
			t.Errorf("%s: status %d, want 404", p, r.StatusCode)
		}
		assertSecurity(t, r, p)
	}
}

func TestMethods(t *testing.T) {
	s := mustSite(t, defaultFiles())
	for _, m := range []string{"POST", "PUT", "DELETE", "OPTIONS", "PATCH"} {
		r := do(t, s, m, "/", nil)
		if r.StatusCode != 405 || r.Header.Get("Allow") != "GET, HEAD" {
			t.Errorf("%s: status %d, Allow %q", m, r.StatusCode, r.Header.Get("Allow"))
		}
		assertSecurity(t, r, m)
	}
	r := do(t, s, "HEAD", "/sw.js", nil)
	if r.StatusCode != 200 || body(t, r) != "" || r.Header.Get("Content-Length") == "" {
		t.Errorf("HEAD: %d %v", r.StatusCode, r.Header)
	}
}

func TestGzip(t *testing.T) {
	s := mustSite(t, defaultFiles())
	r := do(t, s, "GET", "/sw.js", map[string]string{"Accept-Encoding": "br, gzip;q=0.8"})
	if r.Header.Get("Content-Encoding") != "gzip" || !strings.Contains(r.Header.Get("Vary"), "Accept-Encoding") {
		t.Fatalf("want gzip: %v", r.Header)
	}
	assertSecurity(t, r, "gzip")
	if r.Header.Get("Cache-Control") != "no-cache" {
		t.Error("gzip response lost Cache-Control")
	}
	zr, err := gzip.NewReader(r.Body)
	if err != nil {
		t.Fatal(err)
	}
	if plain, _ := io.ReadAll(zr); string(plain) != bigJS {
		t.Error("gzip body")
	}

	for name, hdr := range map[string]map[string]string{
		"no Accept-Encoding": nil,
		"gzip;q=0":           {"Accept-Encoding": "gzip;q=0, br"},
		"Range":              {"Accept-Encoding": "gzip", "Range": "bytes=0-9"},
	} {
		r := do(t, s, "GET", "/sw.js", hdr)
		if r.Header.Get("Content-Encoding") != "" {
			t.Errorf("%s: want identity", name)
		}
		if !strings.Contains(r.Header.Get("Vary"), "Accept-Encoding") {
			t.Errorf("%s: Vary missing", name)
		}
	}
	// Files without a gzip variant are never encoded and do not vary.
	r = do(t, s, "GET", "/", map[string]string{"Accept-Encoding": "gzip"})
	if r.Header.Get("Content-Encoding") != "" || r.Header.Get("Vary") != "" {
		t.Errorf("index.html: %v", r.Header)
	}
}

func TestConditionalAndRange(t *testing.T) {
	s := mustSite(t, defaultFiles())
	etag := do(t, s, "GET", "/sw.js", nil).Header.Get("ETag")
	r := do(t, s, "GET", "/sw.js", map[string]string{"If-None-Match": etag})
	if r.StatusCode != 304 {
		t.Fatalf("If-None-Match: %d", r.StatusCode)
	}
	assertSecurity(t, r, "304")
	if r.Header.Get("Cache-Control") != "no-cache" {
		t.Error("304 lost Cache-Control")
	}
	gzETag := do(t, s, "GET", "/sw.js", map[string]string{"Accept-Encoding": "gzip"}).Header.Get("ETag")
	if gzETag == etag {
		t.Fatal("gzip and identity share an ETag")
	}
	if r := do(t, s, "GET", "/sw.js", map[string]string{"Accept-Encoding": "gzip", "If-None-Match": gzETag}); r.StatusCode != 304 {
		t.Errorf("gzip If-None-Match: %d", r.StatusCode)
	}

	r = do(t, s, "GET", "/sw.js", map[string]string{"Range": "bytes=0-9"})
	if r.StatusCode != 206 || body(t, r) != bigJS[:10] {
		t.Errorf("Range: %d", r.StatusCode)
	}
	assertSecurity(t, r, "206")
	r = do(t, s, "GET", "/sw.js", map[string]string{"Range": "bytes=999999-"})
	if r.StatusCode != 416 {
		t.Errorf("bad Range: %d", r.StatusCode)
	}
	assertSecurity(t, r, "416")
}

func TestAcceptsGzip(t *testing.T) {
	cases := map[string]bool{
		"":                    false,
		"gzip":                true,
		"GZIP":                true,
		"deflate, gzip":       true,
		"x-gzip":              true,
		"gzip;q=0":            false,
		"gzip; q=0.000":       false,
		"gzip;q=0.5":          true,
		"br":                  false,
		"*":                   false,
		"gzipfoo":             false,
		"identity, gzip ;q=1": true,
	}
	for in, want := range cases {
		if got := acceptsGzip([]string{in}); got != want {
			t.Errorf("%q: %v", in, got)
		}
	}
}
