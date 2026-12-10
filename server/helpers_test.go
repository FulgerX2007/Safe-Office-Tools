package main

import (
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"slices"
	"strings"
	"testing"
	"testing/fstest"
)

const testHeaders = `/*
  Content-Security-Policy: default-src 'self'; connect-src 'self'
  X-Content-Type-Options: nosniff
  Cross-Origin-Opener-Policy: same-origin

/sw.js
  Cache-Control: no-cache

/assets/*
  Cache-Control: public, max-age=31536000, immutable
`

// testFS returns a site with a matching SHA256SUMS. Files map name → content;
// _headers is added unless present.
func testFS(files map[string]string) fstest.MapFS {
	if _, ok := files[headersFile]; !ok {
		files[headersFile] = testHeaders
	}
	fsys := fstest.MapFS{}
	var names []string
	for name, body := range files {
		fsys[name] = &fstest.MapFile{Data: []byte(body)}
		names = append(names, name)
	}
	slices.Sort(names)
	var sums strings.Builder
	for _, name := range names {
		sum := sha256.Sum256([]byte(files[name]))
		fmt.Fprintf(&sums, "%s  %s\n", hex.EncodeToString(sum[:]), name)
	}
	fsys[sumsFile] = &fstest.MapFile{Data: []byte(sums.String())}
	return fsys
}

var bigJS = strings.Repeat("console.log('compressible');\n", 200)

func defaultFiles() map[string]string {
	return map[string]string{
		"index.html":              "<!doctype html><title>t</title>",
		"sw.js":                   bigJS,
		"assets/main-AbCd1234.js": bigJS,
		"assets/w-AbCd1234.mjs":   "export {}",
		"pdfjs/wasm/x.wasm":       "\x00asm",
		"pdfjs/cmaps/LICENSE":     "license",
		"icons/icon.png":          "\x89PNG",
	}
}

func mustSite(t *testing.T, files map[string]string) *site {
	t.Helper()
	s, err := loadSite(testFS(files))
	if err != nil {
		t.Fatal(err)
	}
	return s
}
