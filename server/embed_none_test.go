//go:build nosite

package main

import (
	"bytes"
	"context"
	"io"
	"testing"
)

func TestNoSite(t *testing.T) {
	var stderr bytes.Buffer
	if got := run(context.Background(), []string{"sums"}, io.Discard, &stderr); got != 1 {
		t.Errorf("sums: exit %d", got)
	}
	if got := run(context.Background(), []string{"-addr", "127.0.0.1:0"}, io.Discard, &stderr); got != 1 {
		t.Errorf("serve: exit %d", got)
	}
}
