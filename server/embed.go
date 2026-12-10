//go:build !nosite

package main

import (
	"embed"
	"io/fs"
)

// The built site. `server/site/` is a copy of dist/ made by the Dockerfile or
// `npm run server`; it is not in git. Without it, build or test with
// `-tags nosite`.
//
//go:embed all:site
var embedded embed.FS

func siteFS() (fs.FS, error) { return fs.Sub(embedded, "site") }
