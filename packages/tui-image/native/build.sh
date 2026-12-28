#!/usr/bin/env bash
# The image decoder (image.c with the vendored stb_image.h) as native/out/libtuiimage.a,
# which the FFI manifest (ffi.json) links, and a small host executable for the node
# stand-in. Builds again only when a source is newer. A cross target (LIGHT_TARGET,
# the compiler triple) builds the archive into native/out/<triple>/ with zig cc.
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
lib="$out/libtuiimage.a"
host="$here/out/image-host"
mkdir -p "$out"
need_lib=0
[ -f "$lib" ] || need_lib=1
for src in "$here/image.c" "$here/build.sh" "$here/vendor/stb_image.h"; do
  [ "$src" -nt "$lib" ] && need_lib=1
done
if [ "$need_lib" = 1 ]; then
  "${cc[@]}" -std=gnu11 -O2 -w -D_GNU_SOURCE -I"$here/vendor" -c "$here/image.c" -o "$out/image.o"
  rm -f "$lib"
  ar rcs "$lib" "$out/image.o"
  echo "built $lib ($(du -h "$lib" | cut -f1))"
fi
if [ -z "$target" ]; then
  need_host=0
  [ -x "$host" ] || need_host=1
  for src in "$here/image.c" "$here/image_host.c" "$here/build.sh" "$here/vendor/stb_image.h"; do
    [ "$src" -nt "$host" ] && need_host=1
  done
  if [ "$need_host" = 1 ]; then
    "${cc[@]}" -std=gnu11 -O2 -w -D_GNU_SOURCE -I"$here/vendor" "$here/image.c" "$here/image_host.c" -o "$host"
    echo "built $host"
  fi
fi
