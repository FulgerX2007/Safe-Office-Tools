package main

import (
	"bufio"
	"fmt"
	"net/http"
	"strings"
)

// headerRule is one block of a `_headers` file: a path pattern and its headers.
type headerRule struct {
	pattern string
	prefix  bool // pattern ends in `/*`: matches every path under it
	headers []header
}

type header struct{ name, value string }

func (r headerRule) matches(p string) bool {
	if r.prefix {
		return strings.HasPrefix(p, r.pattern)
	}
	return p == r.pattern
}

// headerRules is the parsed `_headers` file (Netlify format), generated from
// security/csp.ts. Only the subset that headersFile() writes is accepted:
//
//	/path            exact path
//	/dir/*  /*       every path under /dir/ (or every path)
//	  Name: value    a header of the block above
//
// Anything else is an error, so a format change in csp.ts stops the server
// instead of silently dropping a security header.
type headerRules []headerRule

func parseHeaders(src string) (headerRules, error) {
	var rules headerRules
	sc := bufio.NewScanner(strings.NewReader(src))
	for n := 1; sc.Scan(); n++ {
		line := sc.Text()
		switch {
		case strings.TrimSpace(line) == "":
			continue
		case strings.HasPrefix(line, "/"):
			rule, err := parsePattern(line)
			if err != nil {
				return nil, fmt.Errorf("_headers:%d: %w", n, err)
			}
			rules = append(rules, rule)
		case line[0] == ' ' || line[0] == '\t':
			if len(rules) == 0 {
				return nil, fmt.Errorf("_headers:%d: header before any path", n)
			}
			h, err := parseHeaderLine(strings.TrimSpace(line))
			if err != nil {
				return nil, fmt.Errorf("_headers:%d: %w", n, err)
			}
			last := &rules[len(rules)-1]
			for _, prev := range last.headers {
				if prev.name == h.name {
					return nil, fmt.Errorf("_headers:%d: %s set twice for %s", n, h.name, last.pattern)
				}
			}
			last.headers = append(last.headers, h)
		default:
			return nil, fmt.Errorf("_headers:%d: unexpected line %q", n, line)
		}
	}
	if err := sc.Err(); err != nil {
		return nil, err
	}
	if len(rules) == 0 {
		return nil, fmt.Errorf("_headers: no rules")
	}
	for _, r := range rules {
		if len(r.headers) == 0 {
			return nil, fmt.Errorf("_headers: %s has no headers", r.pattern)
		}
	}
	return rules, rules.checkConflicts()
}

func parsePattern(line string) (headerRule, error) {
	if strings.ContainsAny(line, " \t:?#%\\") {
		return headerRule{}, fmt.Errorf("unsupported path pattern %q", line)
	}
	if strings.HasSuffix(line, "/*") {
		p := strings.TrimSuffix(line, "*")
		if strings.Contains(p, "*") {
			return headerRule{}, fmt.Errorf("unsupported path pattern %q", line)
		}
		return headerRule{pattern: p, prefix: true}, nil
	}
	if strings.Contains(line, "*") {
		return headerRule{}, fmt.Errorf("unsupported path pattern %q", line)
	}
	return headerRule{pattern: line}, nil
}

func parseHeaderLine(s string) (header, error) {
	name, value, ok := strings.Cut(s, ":")
	if !ok {
		return header{}, fmt.Errorf("expected `Name: value`, got %q", s)
	}
	name = strings.TrimSpace(name)
	value = strings.TrimSpace(value)
	if name == "" || strings.IndexFunc(name, func(r rune) bool { return !isTokenChar(r) }) >= 0 {
		return header{}, fmt.Errorf("invalid header name %q", name)
	}
	if value == "" || strings.IndexFunc(value, func(r rune) bool { return r < 0x20 || r == 0x7f }) >= 0 {
		return header{}, fmt.Errorf("invalid value for %s", name)
	}
	return header{name: http.CanonicalHeaderKey(name), value: value}, nil
}

func isTokenChar(r rune) bool {
	return r < 0x7f && r > 0x20 && !strings.ContainsRune(`"(),/:;<=>?@[\]{}`, r)
}

// checkConflicts rejects two rules that can match the same path and set the
// same header: Netlify would join the values, which is never what we mean.
func (rs headerRules) checkConflicts() error {
	for i, a := range rs {
		for _, b := range rs[i+1:] {
			if !overlap(a, b) {
				continue
			}
			for _, ha := range a.headers {
				for _, hb := range b.headers {
					if ha.name == hb.name {
						return fmt.Errorf("_headers: %s is set by both %s and %s", ha.name, a.pattern, b.pattern)
					}
				}
			}
		}
	}
	return nil
}

func overlap(a, b headerRule) bool {
	switch {
	case a.prefix && b.prefix:
		return strings.HasPrefix(a.pattern, b.pattern) || strings.HasPrefix(b.pattern, a.pattern)
	case a.prefix:
		return a.matches(b.pattern)
	case b.prefix:
		return b.matches(a.pattern)
	default:
		return a.pattern == b.pattern
	}
}

// apply sets the headers of every rule that matches the request path.
func (rs headerRules) apply(h http.Header, urlPath string) {
	for _, r := range rs {
		if r.matches(urlPath) {
			for _, kv := range r.headers {
				h.Set(kv.name, kv.value)
			}
		}
	}
}
