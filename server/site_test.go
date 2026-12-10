package main

import (
	"bytes"
	"compress/gzip"
	"io"
	"strings"
	"testing"
	"testing/fstest"
)

func TestLoadSite(t *testing.T) {
	s := mustSite(t, defaultFiles())
	if _, ok := s.files[headersFile]; ok {
		t.Error("_headers must not be served")
	}
	if _, ok := s.files[sumsFile]; !ok {
		t.Error("SHA256SUMS must be served")
	}
	js := s.files["assets/main-AbCd1234.js"]
	if js.gz == nil || len(js.gz) >= len(js.body) {
		t.Fatal("a large JS file must have a gzip variant")
	}
	zr, err := gzip.NewReader(bytes.NewReader(js.gz))
	if err != nil {
		t.Fatal(err)
	}
	plain, _ := io.ReadAll(zr)
	if string(plain) != bigJS {
		t.Error("gzip variant does not decompress to the file")
	}
	if !strings.HasSuffix(js.gzETag, `-gz"`) || js.gzETag == js.etag {
		t.Errorf("etags %s %s", js.etag, js.gzETag)
	}
	if s.files["index.html"].gz != nil {
		t.Error("a tiny file must not be compressed")
	}
	if again := gzipBytes([]byte(bigJS)); !bytes.Equal(again, js.gz) {
		t.Error("gzip output must be deterministic")
	}
}

func TestLoadSiteRejects(t *testing.T) {
	t.Run("file not in SHA256SUMS", func(t *testing.T) {
		fsys := testFS(defaultFiles())
		fsys["extra.js"] = &fstest.MapFile{Data: []byte("x")}
		expectErr(t, fsys, "not listed")
	})
	t.Run("listed file missing", func(t *testing.T) {
		fsys := testFS(defaultFiles())
		delete(fsys, "sw.js")
		expectErr(t, fsys, "missing: sw.js")
	})
	t.Run("changed file", func(t *testing.T) {
		fsys := testFS(defaultFiles())
		fsys["index.html"] = &fstest.MapFile{Data: []byte("<script>evil()</script>")}
		expectErr(t, fsys, "does not match")
	})
	t.Run("changed _headers", func(t *testing.T) {
		fsys := testFS(defaultFiles())
		fsys[headersFile] = &fstest.MapFile{Data: []byte("/*\n  X-A: b\n")}
		expectErr(t, fsys, "does not match")
	})
	t.Run("no _headers", func(t *testing.T) {
		files := defaultFiles()
		fsys := testFS(files)
		delete(fsys, headersFile)
		var sums []string
		for _, l := range strings.Split(string(fsys[sumsFile].Data), "\n") {
			if !strings.HasSuffix(l, "  "+headersFile) {
				sums = append(sums, l)
			}
		}
		fsys[sumsFile] = &fstest.MapFile{Data: []byte(strings.Join(sums, "\n"))}
		expectErr(t, fsys, "security headers")
	})
	t.Run("broken _headers", func(t *testing.T) {
		files := defaultFiles()
		files[headersFile] = "nonsense\n"
		expectErr(t, testFS(files), "unexpected line")
	})
	t.Run("unknown type", func(t *testing.T) {
		files := defaultFiles()
		files["app.js.map"] = "{}"
		expectErr(t, testFS(files), "unknown file type")
	})
	t.Run("no index.html", func(t *testing.T) {
		files := defaultFiles()
		delete(files, "index.html")
		expectErr(t, testFS(files), "index.html")
	})
	t.Run("no SHA256SUMS", func(t *testing.T) {
		fsys := testFS(defaultFiles())
		delete(fsys, sumsFile)
		expectErr(t, fsys, sumsFile)
	})
	for name, sums := range map[string]string{
		"malformed": "nonsense\n",
		"short":     "abc  index.html\n",
		"not hex":   strings.Repeat("z", 64) + "  index.html\n",
		"bad path":  strings.Repeat("a", 64) + "  ../etc/passwd\n",
		"twice":     strings.Repeat("a", 64) + "  a.js\n" + strings.Repeat("a", 64) + "  a.js\n",
		"empty":     "",
	} {
		t.Run("SHA256SUMS "+name, func(t *testing.T) {
			fsys := testFS(defaultFiles())
			fsys[sumsFile] = &fstest.MapFile{Data: []byte(sums)}
			expectErr(t, fsys, sumsFile)
		})
	}
}

func expectErr(t *testing.T, fsys fstest.MapFS, want string) {
	t.Helper()
	_, err := loadSite(fsys)
	if err == nil || !strings.Contains(err.Error(), want) {
		t.Errorf("got %v, want an error containing %q", err, want)
	}
}
