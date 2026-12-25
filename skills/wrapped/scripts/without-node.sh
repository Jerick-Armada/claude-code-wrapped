#!/bin/sh
# Runs wrapped.mjs on a computer without Node 20 or newer: gets one official Node into a temp folder,
# uses it for every command, and deletes it once the page is made. Nothing is installed.
set -u
version=v24.24.0
# From https://nodejs.org/dist/v24.24.0/SHASUMS256.txt. Change the version and these together.
files='
darwin-arm64.tar.xz b44dda7ea8b483f634fc68905757ce3f75f20a52467d748a12dfc364eb605960
darwin-x64.tar.xz 9f749d88dc6e897408052afabe47634f9543b3f79a1e019324cbc8adba4c4862
linux-arm64.tar.gz b6f6681e3560e4d61ffbcd6686e25640624276f4b6b28015647bbeee0fb9a5a8
linux-x64.tar.gz dde10a3a9dc4b3a942ecd0aef322dd9ed3ad869eebe7988cfba8101efd6ea937
win-x64.zip 97cde0e6f2bfc44422cdb37ea507ca06f257b8bd70852ee532d44684e46561fc
'
temp="${TMPDIR:-/tmp}"
folder="${temp%/}/claude-code-wrapped-node-$(id -u)"

stop() {
  echo "$1" >&2
  exit 1
}
drop() {
  rm -rf "$folder"
  stop "$1"
}

case "$(uname -s)" in
  Darwin) system=darwin ;;
  Linux) system=linux ;;
  MINGW* | MSYS* | CYGWIN*) system=win ;;
  *) stop 'There is no copy of Node for this computer.' ;;
esac
case "$(uname -m)" in
  arm64 | aarch64) chip=arm64 ;;
  x86_64 | amd64) chip=x64 ;;
  *) stop 'There is no copy of Node for this computer.' ;;
esac
[ "$system" = win ] && chip=x64 # Windows on ARM runs it too
line=$(echo "$files" | grep "^$system-$chip\.")
file=${line% *}
fingerprint=${line#* }
name="node-$version-$system-$chip"
node="$folder/$name/bin/node"
[ "$system" = win ] && node="$folder/$name/node.exe"

# The temp folder can be shared, so never run something another person left under this name.
mkdir -m 700 "$folder" 2>/dev/null
if [ -L "$folder" ] || [ ! -O "$folder" ]; then stop "$folder is not yours, so it was not used."; fi
if [ "${1:-}" = clean ]; then rm -rf "$folder"; exit; fi

if [ "$("$node" --version 2>/dev/null)" != "$version" ]; then
  got="$folder/$file"
  curl -fsSL --retry 2 --max-time 200 -o "$got" "https://nodejs.org/dist/$version/node-$version-$file" || drop 'Node could not be downloaded from nodejs.org.'
  sum=$( (sha256sum "$got" || shasum -a 256 "$got") 2>/dev/null | cut -d ' ' -f 1)
  [ "$sum" = "$fingerprint" ] || drop 'The Node download does not match its official fingerprint, so it was not used.'
  if [ "$system" = win ]; then unzip -q "$got" "$name/node.exe" -d "$folder"; else tar -xf "$got" -C "$folder" "$name/bin/node"; fi
  rm -f "$got"
  [ "$("$node" --version 2>/dev/null)" = "$version" ] || drop 'The copy of Node does not run on this computer.'
fi

"$node" "$(dirname "$0")/wrapped.mjs" "$@"
code=$?
if [ "${1:-}" = build ] && [ $code -eq 0 ]; then rm -rf "$folder"; fi
exit $code
