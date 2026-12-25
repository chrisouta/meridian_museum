//go:build !windows

package main

import (
	"errors"
	"fmt"
	"os"
	"os/exec"
	"strings"
)

// Only for trying the program out while working on it: BROWSER names a Chrome, BROWSER_ARGS adds to its command line.
func show(url string, args []string) (<-chan struct{}, error) {
	exe := os.Getenv("BROWSER")
	if exe == "" {
		return nil, errors.New("set BROWSER to a Chrome or Edge program, or open " + url)
	}
	c := exec.Command(exe, append(args, strings.Fields(os.Getenv("BROWSER_ARGS"))...)...)
	return follow(c.Start, c.Wait)
}

func complain(err error) { fmt.Fprintln(os.Stderr, err) }
