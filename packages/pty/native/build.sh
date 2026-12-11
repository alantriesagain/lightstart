#!/usr/bin/env bash
# The pseudo-terminal binding (pty.c) as native/out/libpty.a, which the FFI
# manifest (ffi.json) links. Builds again only when a source is newer. A cross target
# (LIGHT_TARGET, the compiler triple) builds with zig cc into native/out/<triple>/.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd -P)"
target="${LIGHT_TARGET:-}"
if [ -n "$target" ]; then
  out="$here/out/$target"
  cc=(zig cc -target "$target")
else
  out="$here/out"
  cc=("${CC:-cc}")
fi
lib="$out/libpty.a"
[ "$here/pty.c" -nt "$lib" ] || [ "$here/build.sh" -nt "$lib" ] || { [ -f "$lib" ] && exit 0; }
mkdir -p "$out"
"${cc[@]}" -std=gnu11 -O2 -Wall -Wextra -c "$here/pty.c" -o "$out/pty.o"
rm -f "$lib"
ar rcs "$lib" "$out/pty.o"
echo "built $lib ($(du -h "$lib" | cut -f1))"
