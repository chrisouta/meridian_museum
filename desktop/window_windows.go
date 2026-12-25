package main

import (
	"os"
	"os/exec"
	"path/filepath"
	"syscall"
	"unsafe"
)

// show opens the museum in a window of its own with Edge, which is part of Windows, or with Chrome. Without either it
// opens the usual browser, and then nothing tells when that one ends.
func show(url string, args []string) (<-chan struct{}, error) {
	for _, app := range []string{`Microsoft\Edge\Application\msedge.exe`, `Google\Chrome\Application\chrome.exe`} {
		for _, root := range []string{"ProgramFiles(x86)", "ProgramFiles", "LocalAppData"} {
			exe := filepath.Join(os.Getenv(root), app)
			if _, err := os.Stat(exe); os.Getenv(root) == "" || err != nil {
				continue
			}
			c := exec.Command(exe, args...)
			if gone, err := follow(c.Start, c.Wait); err == nil {
				return gone, nil
			}
		}
	}
	return nil, exec.Command("rundll32", "url.dll,FileProtocolHandler", url).Start()
}

func complain(err error) {
	text, _ := syscall.UTF16PtrFromString("The museum could not be opened.\n博物館を開けませんでした。\n无法打开博物馆。\n\n" + err.Error())
	title, _ := syscall.UTF16PtrFromString("The Meridian")
	syscall.NewLazyDLL("user32.dll").NewProc("MessageBoxW").Call(0, uintptr(unsafe.Pointer(text)), uintptr(unsafe.Pointer(title)), 0x10)
}
