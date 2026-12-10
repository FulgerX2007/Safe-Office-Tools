//go:build nosite

package main

import (
	"errors"
	"io/fs"
)

// Built with `-tags nosite` (unit tests without dist/): there is no site to serve.
func siteFS() (fs.FS, error) {
	return nil, errors.New("built with -tags nosite: no site embedded (copy dist/ to server/site/ and rebuild)")
}
