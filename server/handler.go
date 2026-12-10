package main

import (
	"bytes"
	"io/fs"
	"net/http"
	"strconv"
	"strings"
	"time"
)

// ServeHTTP sends a file of the site. The headers of `_headers` go on every
// response, errors and 304 included (nginx `add_header … always`).
func (s *site) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	h := w.Header()
	s.headers.apply(h, r.URL.Path)

	if r.Method != http.MethodGet && r.Method != http.MethodHead {
		h.Set("Allow", "GET, HEAD")
		http.Error(w, "405 method not allowed", http.StatusMethodNotAllowed)
		return
	}
	f := s.lookup(r.URL.Path)
	if f == nil {
		http.NotFound(w, r)
		return
	}

	h.Set("Content-Type", f.contentType)
	body, etag := f.body, f.etag
	if f.gz != nil {
		h.Add("Vary", "Accept-Encoding")
		// Ranges are served from the identity body only: a range of a gzip
		// stream is useless to a client.
		if r.Header.Get("Range") == "" && acceptsGzip(r.Header.Values("Accept-Encoding")) {
			h.Set("Content-Encoding", "gzip")
			body, etag = f.gz, f.gzETag
		}
	}
	h.Set("ETag", etag)
	// No modification time: embedded files have none, the ETag is exact.
	http.ServeContent(w, r, "", time.Time{}, bytes.NewReader(body))
}

// lookup maps a URL path to a file: "/" and "/dir/" mean index.html in that
// directory. There are no directory listings, and anything that is not a
// clean relative path ("..", "//", "\") finds nothing.
func (s *site) lookup(urlPath string) *file {
	name, ok := strings.CutPrefix(urlPath, "/")
	if !ok || strings.ContainsAny(name, "\\\x00") {
		return nil
	}
	if name == "" || strings.HasSuffix(name, "/") {
		name += "index.html"
	}
	if !fs.ValidPath(name) {
		return nil
	}
	return s.files[name]
}

// acceptsGzip reports whether Accept-Encoding allows gzip (q > 0).
func acceptsGzip(values []string) bool {
	for _, v := range values {
		for _, part := range strings.Split(v, ",") {
			coding, params, _ := strings.Cut(strings.TrimSpace(part), ";")
			coding = strings.ToLower(strings.TrimSpace(coding))
			if coding != "gzip" && coding != "x-gzip" {
				continue
			}
			q := 1.0
			for _, p := range strings.Split(params, ";") {
				k, val, _ := strings.Cut(strings.TrimSpace(p), "=")
				if strings.EqualFold(k, "q") {
					if f, err := strconv.ParseFloat(val, 64); err == nil {
						q = f
					}
				}
			}
			return q > 0
		}
	}
	return false
}
