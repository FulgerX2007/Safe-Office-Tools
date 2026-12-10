// Command safe-office-tools serves the built site (dist/, embedded at build
// time) with the security headers of its `_headers` file. It replaces nginx
// in the Docker image: one static binary, nothing written to disk, no shell.
//
// The server only sends static files. Documents are converted in the browser
// and are never sent to it.
//
//	safe-office-tools [serve] [-addr :8080] [-access-log]
//	safe-office-tools healthcheck [-url http://127.0.0.1:8080/]
//	safe-office-tools sums        print the embedded SHA256SUMS
package main

import (
	"context"
	"errors"
	"flag"
	"fmt"
	"io"
	"io/fs"
	"log"
	"net"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"
)

func main() {
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	os.Exit(run(ctx, os.Args[1:], os.Stdout, os.Stderr))
}

func run(ctx context.Context, args []string, stdout, stderr io.Writer) int {
	cmd := "serve"
	if len(args) > 0 && args[0] != "" && args[0][0] != '-' {
		cmd, args = args[0], args[1:]
	}
	switch cmd {
	case "serve":
		return cmdServe(ctx, args, stderr)
	case "healthcheck":
		return cmdHealthcheck(args, stderr)
	case "sums":
		return cmdSums(stdout, stderr)
	default:
		fmt.Fprintf(stderr, "unknown command %q (serve, healthcheck, sums)\n", cmd)
		return 2
	}
}

func cmdServe(ctx context.Context, args []string, stderr io.Writer) int {
	fl := flag.NewFlagSet("serve", flag.ContinueOnError)
	fl.SetOutput(stderr)
	addr := fl.String("addr", ":8080", "listen address")
	accessLog := fl.Bool("access-log", false, "log every request (method, path, status, client address)")
	if err := fl.Parse(args); err != nil {
		return 2
	}
	logger := log.New(stderr, "", log.LstdFlags|log.LUTC)

	fsys, err := siteFS()
	if err == nil {
		var s *site
		if s, err = loadSite(fsys); err == nil {
			err = serve(ctx, *addr, handler(s, *accessLog, logger), logger, len(s.files))
		}
	}
	if err != nil {
		logger.Printf("error: %v", err)
		return 1
	}
	return 0
}

func handler(s *site, accessLog bool, logger *log.Logger) http.Handler {
	if !accessLog {
		return s
	}
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		rec := &statusRecorder{ResponseWriter: w, status: http.StatusOK}
		s.ServeHTTP(rec, r)
		logger.Printf("%s %s %q %d", r.RemoteAddr, r.Method, r.URL.Path, rec.status)
	})
}

type statusRecorder struct {
	http.ResponseWriter
	status int
}

func (r *statusRecorder) WriteHeader(code int) {
	r.status = code
	r.ResponseWriter.WriteHeader(code)
}

func newServer(h http.Handler, logger *log.Logger) *http.Server {
	return &http.Server{
		Handler:           h,
		ReadHeaderTimeout: 5 * time.Second,
		ReadTimeout:       10 * time.Second,
		WriteTimeout:      60 * time.Second, // the pdf.js worker is ~1 MB; slow mobile links
		IdleTimeout:       120 * time.Second,
		MaxHeaderBytes:    16 << 10,
		ErrorLog:          logger,
	}
}

// serve runs until ctx is cancelled (SIGTERM from `docker stop`), then lets
// open requests finish.
func serve(ctx context.Context, addr string, h http.Handler, logger *log.Logger, files int) error {
	ln, err := net.Listen("tcp", addr)
	if err != nil {
		return err
	}
	srv := newServer(h, logger)
	logger.Printf("serving %d files on %s", files, ln.Addr())

	done := make(chan error, 1)
	go func() { done <- srv.Serve(ln) }()
	select {
	case err := <-done:
		return err
	case <-ctx.Done():
	}
	shutdownCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	err = srv.Shutdown(shutdownCtx)
	if e := <-done; !errors.Is(e, http.ErrServerClosed) && err == nil {
		err = e
	}
	logger.Printf("stopped")
	return err
}

// cmdHealthcheck is the Docker HEALTHCHECK: a scratch image has no wget.
func cmdHealthcheck(args []string, stderr io.Writer) int {
	fl := flag.NewFlagSet("healthcheck", flag.ContinueOnError)
	fl.SetOutput(stderr)
	url := fl.String("url", "http://127.0.0.1:8080/", "URL that must answer 200")
	if err := fl.Parse(args); err != nil {
		return 2
	}
	// One request, no idle connection left behind on the server.
	client := &http.Client{Timeout: 3 * time.Second, Transport: &http.Transport{DisableKeepAlives: true}}
	resp, err := client.Get(*url)
	if err != nil {
		fmt.Fprintf(stderr, "unhealthy: %v\n", err)
		return 1
	}
	_, _ = io.Copy(io.Discard, resp.Body)
	_ = resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		fmt.Fprintf(stderr, "unhealthy: %s\n", resp.Status)
		return 1
	}
	return 0
}

// cmdSums prints the embedded SHA256SUMS, to compare the image with a build
// from source: a scratch image has no cat.
func cmdSums(stdout, stderr io.Writer) int {
	fsys, err := siteFS()
	if err == nil {
		var b []byte
		if b, err = fs.ReadFile(fsys, sumsFile); err == nil {
			_, err = stdout.Write(b)
		}
	}
	if err != nil {
		fmt.Fprintf(stderr, "error: %v\n", err)
		return 1
	}
	return 0
}
