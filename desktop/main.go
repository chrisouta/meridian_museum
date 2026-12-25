// The Meridian for Windows: the whole museum in one file. The program holds every page, picture and shape, hands them
// to a browser window on this computer only, and ends when that window is closed. Nothing is downloaded or installed.
package main

import (
	"bytes"
	"embed"
	"flag"
	"fmt"
	"io"
	"io/fs"
	"mime"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"sync"
	"time"
)

//go:embed all:site
var held embed.FS

//go:embed icon.ico
var icon []byte

var version = "dev"

// Always the same port if it is free: the browser keeps language and settings per address.
const firstPort, ports = 47823, 10

// Windows lets other programs redefine file types, so they are stated here.
var types = map[string]string{".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json", ".webp": "image/webp", ".jpg": "image/jpeg", ".woff2": "font/woff2", ".bin": "application/octet-stream", ".mp4": "video/mp4", ".webm": "video/webm"}

// visitors counts the museum windows that are open: each keeps one request to /-/open running.
type visitors struct {
	sync.Mutex
	open int
	ever bool
	last time.Time
}

func (v *visitors) change(n int) {
	v.Lock()
	defer v.Unlock()
	v.open += n
	v.ever = true
	v.last = time.Now()
}

// done tells whether the program can end. closed: the browser we started has ended.
func (v *visitors) done(start time.Time, closed bool) bool {
	v.Lock()
	defer v.Unlock()
	switch {
	case v.open > 0:
		return false
	case !v.ever:
		return time.Since(start) > 2*time.Minute
	case closed:
		return time.Since(v.last) > 4*time.Second // long enough for a reload
	default:
		return time.Since(v.last) > 30*time.Second
	}
}

func handler(site fs.FS, v *visitors) (http.Handler, error) {
	index, err := fs.ReadFile(site, "index.html")
	if err != nil {
		return nil, err
	}
	index = bytes.Replace(index, []byte("</body>"), []byte("<script>new EventSource('/-/open')</script>\n</body>"), 1)
	for ext, t := range types {
		if err := mime.AddExtensionType(ext, t); err != nil {
			return nil, err
		}
	}
	files := http.FileServerFS(site)
	mux := http.NewServeMux()
	mux.HandleFunc("/-/version", func(w http.ResponseWriter, r *http.Request) { fmt.Fprint(w, "The Meridian "+version) })
	mux.HandleFunc("/-/open", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "text/event-stream")
		fmt.Fprint(w, ": hello\n\n")
		w.(http.Flusher).Flush()
		v.change(1)
		defer v.change(-1)
		<-r.Context().Done()
	})
	mux.HandleFunc("/favicon.ico", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "image/x-icon")
		w.Write(icon)
	})
	mux.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store") // it is all here already, no second copy on disk
		if r.URL.Path == "/" || r.URL.Path == "/index.html" {
			w.Header().Set("Content-Type", types[".html"])
			w.Write(index)
			return
		}
		files.ServeHTTP(w, r)
	})
	return mux, nil
}

// listen opens a port that only this computer can reach. If the museum is already running, it returns that address instead.
func listen() (net.Listener, string, error) {
	var last error
	for port := firstPort; port < firstPort+ports; port++ {
		at := fmt.Sprintf("127.0.0.1:%d", port)
		l, err := net.Listen("tcp4", at)
		if err == nil {
			return l, "http://" + at + "/", nil
		}
		last = err
		c := http.Client{Timeout: 2 * time.Second}
		if r, err := c.Get("http://" + at + "/-/version"); err == nil {
			b, _ := io.ReadAll(io.LimitReader(r.Body, 100))
			r.Body.Close()
			if string(b) == "The Meridian "+version {
				return nil, "http://" + at + "/", nil
			}
		}
	}
	return nil, "", last
}

func main() {
	devtools := flag.Int("test", 0, "for tests: let the browser be driven through this port, and draw without a graphics card")
	flag.Parse()
	if err := run(*devtools); err != nil {
		complain(err)
		os.Exit(1)
	}
}

func run(devtools int) error {
	site, err := fs.Sub(held, "site")
	if err != nil {
		return err
	}
	v := &visitors{}
	h, err := handler(site, v)
	if err != nil {
		return err
	}
	l, url, err := listen()
	if err != nil {
		return err
	}
	dir, err := os.UserCacheDir()
	if err != nil {
		dir = os.TempDir()
	}
	args := []string{"--app=" + url, "--user-data-dir=" + filepath.Join(dir, "The Meridian"), "--no-first-run", "--no-default-browser-check", "--disable-background-mode", "--start-maximized"}
	if devtools > 0 {
		args = append(args, fmt.Sprintf("--remote-debugging-port=%d", devtools), "--enable-unsafe-swiftshader")
	}
	if l == nil { // already running: only another window
		_, err := show(url, args)
		return err
	}
	stopped := make(chan error, 1)
	go func() { stopped <- http.Serve(l, h) }()
	start := time.Now()
	gone, err := show(url, args)
	if err != nil {
		return err
	}
	closed := false
	for tick := time.NewTicker(time.Second); ; {
		select {
		case err := <-stopped:
			return err
		case <-gone:
			closed, gone = true, nil
		case <-tick.C:
			if v.done(start, closed) {
				return nil
			}
		}
	}
}

// follow starts a browser; the channel is closed when it has ended.
func follow(start func() error, wait func() error) (<-chan struct{}, error) {
	if err := start(); err != nil {
		return nil, err
	}
	gone := make(chan struct{})
	go func() { wait(); close(gone) }()
	return gone, nil
}
