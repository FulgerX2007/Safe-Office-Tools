package main

import "testing"

func TestContentType(t *testing.T) {
	cases := map[string]string{
		"index.html":                         "text/html; charset=utf-8",
		"assets/pdf.worker.min-X.mjs":        "text/javascript; charset=utf-8",
		"sw.js":                              "text/javascript; charset=utf-8",
		"manifest.webmanifest":               "application/manifest+json",
		"pdfjs/wasm/openjpeg.wasm":           "application/wasm",
		"pdfjs/cmaps/Adobe-GB1-UCS2.bcmap":   "application/octet-stream",
		"pdfjs/standard_fonts/LICENSE_FOXIT": "text/plain; charset=utf-8",
		"SHA256SUMS":                         "text/plain; charset=utf-8",
		"icons/ICON.PNG":                     "image/png",
	}
	for name, want := range cases {
		got, err := contentType(name)
		if err != nil || got != want {
			t.Errorf("%s: got %q, %v; want %q", name, got, err, want)
		}
	}
	for _, name := range []string{"a.exe", "Makefile", "x.map"} {
		if _, err := contentType(name); err == nil {
			t.Errorf("%s: want an error for an unknown type", name)
		}
	}
}
