package main

import (
	"fmt"
	"path"
	"strings"
)

// The MIME table is explicit on purpose. A scratch image has no
// /etc/mime.types, and with `X-Content-Type-Options: nosniff` a wrong type
// breaks loading (module scripts, `instantiateStreaming` for wasm). A file
// type that is not listed here stops the server at startup, so a new kind of
// file in dist/ needs one line here.
var mimeTypes = map[string]string{
	".html":        "text/html; charset=utf-8",
	".js":          "text/javascript; charset=utf-8",
	".mjs":         "text/javascript; charset=utf-8",
	".css":         "text/css; charset=utf-8",
	".json":        "application/json",
	".webmanifest": "application/manifest+json",
	".svg":         "image/svg+xml",
	".png":         "image/png",
	".ico":         "image/x-icon",
	".wasm":        "application/wasm",
	".ttf":         "font/ttf",
	".woff2":       "font/woff2",
	// pdf.js resources: binary cMaps, Type1 fonts, ICC profiles.
	".bcmap": "application/octet-stream",
	".pfb":   "application/octet-stream",
	".icc":   "application/octet-stream",
	".txt":   "text/plain; charset=utf-8",
}

const textPlain = "text/plain; charset=utf-8"

// contentType returns the type of a file by its name, or an error for a type
// the server does not know.
func contentType(name string) (string, error) {
	base := path.Base(name)
	ext := path.Ext(base)
	if ext == "" {
		// Extensionless text files: SHA256SUMS and the pdf.js LICENSE files.
		if base == sumsFile || strings.HasPrefix(base, "LICENSE") {
			return textPlain, nil
		}
		return "", fmt.Errorf("%s: no file extension and no known type", name)
	}
	if t, ok := mimeTypes[strings.ToLower(ext)]; ok {
		return t, nil
	}
	return "", fmt.Errorf("%s: unknown file type %q (add it to server/mime.go)", name, ext)
}
