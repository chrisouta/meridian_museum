#!/bin/bash
# Builds out/The-Meridian.exe from the website in the folder above. bash desktop/build.sh 1.0.0
# Needs Go and x86_64-w64-mingw32-windres (package binutils-mingw-w64-x86-64), on any Linux computer.
set -euo pipefail
cd "$(dirname "$0")"; V=${1:?which version, for example 1.0.0}; N=${V%%-*}
rm -rf site out; mkdir -p site out
for f in index.html css data fonts js vendor LICENSE; do if [ -e "../$f" ]; then cp -r "../$f" site/; fi; done
for f in site/index.html site/data/content.json site/js/main.js; do test -s "$f"; done
cat > out/program.rc <<RC
1 ICON "icon.ico"
1 VERSIONINFO
FILEVERSION ${N//./,},0
PRODUCTVERSION ${N//./,},0
BEGIN
  BLOCK "StringFileInfo"
  BEGIN
    BLOCK "040904B0"
    BEGIN
      VALUE "FileDescription", "The Meridian museum"
      VALUE "ProductName", "The Meridian"
      VALUE "ProductVersion", "$V"
      VALUE "FileVersion", "$V"
      VALUE "OriginalFilename", "The-Meridian.exe"
    END
  END
  BLOCK "VarFileInfo"
  BEGIN
    VALUE "Translation", 0x409, 1200
  END
END
RC
# windres wants a C preprocessor; the file has nothing to preprocess, so it is only passed on
printf '#!/bin/bash\ncat "${!#}"\n' > out/pass; chmod +x out/pass
x86_64-w64-mingw32-windres --preprocessor="$PWD/out/pass" --input-format=rc --output-format=coff -o rsrc_windows_amd64.syso out/program.rc
go vet ./...
CGO_ENABLED=0 GOOS=windows GOARCH=amd64 go vet ./...
CGO_ENABLED=0 GOOS=windows GOARCH=amd64 go build -trimpath -ldflags "-H windowsgui -X main.version=$V" -o out/The-Meridian.exe .
if [ "${LINUX:-}" ]; then CGO_ENABLED=0 go build -trimpath -ldflags "-X main.version=$V" -o out/the-meridian .; fi
rm -f rsrc_windows_amd64.syso out/program.rc out/pass
(cd out && sha256sum The-Meridian.exe | tee The-Meridian.exe.sha256); ls -l out
