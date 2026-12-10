package main

import (
	"bytes"
	"context"
	"io"
	"log"
	"net"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

func TestHealthcheck(t *testing.T) {
	ok := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {}))
	defer ok.Close()
	bad := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) { w.WriteHeader(500) }))
	defer bad.Close()
	closed := httptest.NewServer(http.NotFoundHandler())
	closed.Close()

	for url, want := range map[string]int{ok.URL: 0, bad.URL: 1, closed.URL: 1} {
		var stderr bytes.Buffer
		if got := run(context.Background(), []string{"healthcheck", "-url", url}, io.Discard, &stderr); got != want {
			t.Errorf("%s: exit %d, want %d (%s)", url, got, want, stderr.String())
		}
	}
}

func TestRunUsage(t *testing.T) {
	var stderr bytes.Buffer
	if got := run(context.Background(), []string{"nope"}, io.Discard, &stderr); got != 2 {
		t.Errorf("unknown command: exit %d", got)
	}
	if got := run(context.Background(), []string{"serve", "-bogus"}, io.Discard, &stderr); got != 2 {
		t.Errorf("bad flag: exit %d", got)
	}
}

// serve answers with the security headers and stops cleanly on cancel.
func TestServeAndShutdown(t *testing.T) {
	s := mustSite(t, defaultFiles())
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	addr := ln.Addr().String()
	ln.Close()

	var logs bytes.Buffer
	logger := log.New(&logs, "", 0)
	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan error, 1)
	go func() { done <- serve(ctx, addr, handler(s, true, logger), logger, len(s.files)) }()

	// No keep-alive: the default transport may dial a spare connection that
	// never sends a request, and Shutdown waits 5 s for such a connection.
	client := &http.Client{Transport: &http.Transport{DisableKeepAlives: true}}
	var resp *http.Response
	for i := 0; i < 50; i++ {
		if resp, err = client.Get("http://" + addr + "/sw.js"); err == nil {
			break
		}
		time.Sleep(20 * time.Millisecond)
	}
	if err != nil {
		t.Fatal(err)
	}
	resp.Body.Close()
	if resp.StatusCode != 200 || resp.Header.Get("Cache-Control") != "no-cache" {
		t.Errorf("GET /sw.js: %d %v", resp.StatusCode, resp.Header)
	}
	if got := run(context.Background(), []string{"healthcheck", "-url", "http://" + addr + "/"}, io.Discard, io.Discard); got != 0 {
		t.Errorf("healthcheck against the server: exit %d", got)
	}

	cancel()
	select {
	case err := <-done:
		if err != nil {
			t.Errorf("serve: %v", err)
		}
	case <-time.After(15 * time.Second):
		t.Fatal("serve did not stop")
	}
	out := logs.String()
	if !strings.Contains(out, `GET "/sw.js" 200`) || !strings.Contains(out, "stopped") {
		t.Errorf("logs: %s", out)
	}
}

func TestAccessLogOff(t *testing.T) {
	s := mustSite(t, defaultFiles())
	var logs bytes.Buffer
	h := handler(s, false, log.New(&logs, "", 0))
	h.ServeHTTP(httptest.NewRecorder(), httptest.NewRequest("GET", "/", nil))
	if logs.Len() != 0 {
		t.Errorf("access log written while off: %s", logs.String())
	}
}

func TestServeListenError(t *testing.T) {
	logger := log.New(io.Discard, "", 0)
	if err := serve(context.Background(), "256.0.0.1:1", http.NotFoundHandler(), logger, 0); err == nil {
		t.Error("want a listen error")
	}
}
