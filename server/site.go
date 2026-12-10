package main

import (
	"bufio"
	"bytes"
	"compress/gzip"
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"io/fs"
	"slices"
	"strings"
)

const (
	sumsFile    = "SHA256SUMS"
	headersFile = "_headers"

	// A gzip variant is kept only when it is at least this much smaller.
	minGzipSaving = 0.10
	minGzipSize   = 1024
)

// file is one served file, fully prepared at startup.
type file struct {
	body        []byte
	gz          []byte // nil: always served as is
	contentType string
	etag        string // of body
	gzETag      string // of gz
}

// site holds everything the server sends. It is built once, before the port
// is opened, and never changes.
type site struct {
	files   map[string]*file // by path without the leading slash: "index.html"
	headers headerRules
	sums    []byte
}

// loadSite reads every file of fsys into memory and checks it against
// SHA256SUMS: a file that is not listed, a listed file that is missing, or a
// different hash is an error. What the server sends is therefore exactly the
// build that SHA256SUMS describes (and `_headers` is part of that build).
func loadSite(fsys fs.FS) (*site, error) {
	sums, err := fs.ReadFile(fsys, sumsFile)
	if err != nil {
		return nil, fmt.Errorf("read %s: %w", sumsFile, err)
	}
	want, err := parseSums(sums)
	if err != nil {
		return nil, err
	}

	s := &site{files: map[string]*file{}, sums: sums}
	var names []string
	err = fs.WalkDir(fsys, ".", func(name string, d fs.DirEntry, err error) error {
		if err != nil || d.IsDir() {
			return err
		}
		if !d.Type().IsRegular() {
			return fmt.Errorf("%s: not a regular file", name)
		}
		names = append(names, name)
		return nil
	})
	if err != nil {
		return nil, err
	}

	for _, name := range names {
		if name == sumsFile {
			continue
		}
		body, err := fs.ReadFile(fsys, name)
		if err != nil {
			return nil, err
		}
		sum := sha256.Sum256(body)
		got := hex.EncodeToString(sum[:])
		exp, listed := want[name]
		if !listed {
			return nil, fmt.Errorf("%s is not listed in %s", name, sumsFile)
		}
		if got != exp {
			return nil, fmt.Errorf("%s: SHA-256 %s does not match %s (%s)", name, got, sumsFile, exp)
		}
		delete(want, name)

		if name == headersFile {
			if s.headers, err = parseHeaders(string(body)); err != nil {
				return nil, err
			}
			continue // deploy file, not part of the site
		}
		f, err := prepare(name, body, got)
		if err != nil {
			return nil, err
		}
		s.files[name] = f
	}
	if len(want) > 0 {
		missing := make([]string, 0, len(want))
		for name := range want {
			missing = append(missing, name)
		}
		slices.Sort(missing)
		return nil, fmt.Errorf("listed in %s but missing: %s", sumsFile, strings.Join(missing, ", "))
	}
	if s.headers == nil {
		return nil, fmt.Errorf("%s is missing: the server never runs without the security headers", headersFile)
	}
	if _, ok := s.files["index.html"]; !ok {
		return nil, fmt.Errorf("index.html is missing")
	}

	// SHA256SUMS itself is served too (the verification page links to it).
	f, err := prepare(sumsFile, sums, sha256Hex(sums))
	if err != nil {
		return nil, err
	}
	s.files[sumsFile] = f
	return s, nil
}

// parseSums reads `sha256sum` output: "<64 hex>  <path>" per line.
func parseSums(b []byte) (map[string]string, error) {
	m := map[string]string{}
	sc := bufio.NewScanner(bytes.NewReader(b))
	for n := 1; sc.Scan(); n++ {
		sum, name, ok := strings.Cut(sc.Text(), "  ")
		if !ok || len(sum) != sha256.Size*2 || name == "" || !fs.ValidPath(name) {
			return nil, fmt.Errorf("%s:%d: malformed line", sumsFile, n)
		}
		if _, err := hex.DecodeString(sum); err != nil {
			return nil, fmt.Errorf("%s:%d: malformed hash", sumsFile, n)
		}
		if _, dup := m[name]; dup {
			return nil, fmt.Errorf("%s:%d: %s listed twice", sumsFile, n, name)
		}
		m[name] = sum
	}
	if err := sc.Err(); err != nil {
		return nil, err
	}
	if len(m) == 0 {
		return nil, fmt.Errorf("%s is empty", sumsFile)
	}
	return m, nil
}

func prepare(name string, body []byte, sum string) (*file, error) {
	ct, err := contentType(name)
	if err != nil {
		return nil, err
	}
	f := &file{body: body, contentType: ct, etag: `"` + sum[:32] + `"`}
	if gz := gzipBytes(body); gz != nil {
		f.gz = gz
		f.gzETag = `"` + sum[:32] + `-gz"`
	}
	return f, nil
}

// gzipBytes returns the gzip form of b, or nil when it would not save enough.
// The output is deterministic: no name and no modification time in the header.
func gzipBytes(b []byte) []byte {
	if len(b) < minGzipSize {
		return nil
	}
	var buf bytes.Buffer
	w, _ := gzip.NewWriterLevel(&buf, gzip.BestCompression)
	_, _ = w.Write(b)
	_ = w.Close()
	if float64(buf.Len()) > float64(len(b))*(1-minGzipSaving) {
		return nil
	}
	return buf.Bytes()
}

func sha256Hex(b []byte) string {
	sum := sha256.Sum256(b)
	return hex.EncodeToString(sum[:])
}
