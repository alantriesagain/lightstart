#!/usr/bin/env bash
# The plugins' QuickJS: scriptc's vendored quickjs-ng and the shim (wcjs.c) as native/out/libwcjs.a,
# which the FFI manifest (ffi.json) links. scriptc's runtime links its own copy of QuickJS's regex
# and Unicode code, and libregexp calls hooks its host defines (lre_realloc, lre_check_timeout,
# lre_check_stack_overflow); so this copy's every exported regex, Unicode and number-conversion
# symbol is renamed qjs_*, keeping the two apart (on Mach-O, nm shows C symbols with a leading
# underscore, which is stripped first). Builds again only when a source is newer.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd -P)"
root="$(cd "$here/../../.." && pwd -P)"
# QuickJS comes from QUICKJS_DIR, else a scriptc checkout beside light, else the sources the
# installed scriptc's CLI package ships for its runtime.
quickjs="${QUICKJS_DIR:-$root/../scriptc/packages/runtime/vendor/quickjs-ng}"
if [ -z "${QUICKJS_DIR:-}" ] && [ ! -f "$quickjs/quickjs.c" ]; then
  quickjs="$(cd "$here" && node --input-type=module -e '
    import { createRequire } from "node:module";
    import { existsSync } from "node:fs";
    import { dirname, join } from "node:path";
    const fromScriptc = createRequire(createRequire(import.meta.url + "/../x.js").resolve("scriptc/package.json"));
    const base = `@scriptc/cli-${process.platform}-${process.arch}`;
    for (const name of [base, `${base}-gnu`, `${base}-musl`]) {
      try {
        const dir = join(dirname(fromScriptc.resolve(`${name}/package.json`)), "dist/lib/runtime-sources/vendor/quickjs-ng");
        if (existsSync(join(dir, "quickjs.c"))) { console.log(dir); break; }
      } catch {}
    }
  ')"
fi
if [ ! -f "$quickjs/quickjs.c" ]; then
  echo "plugins: no QuickJS sources; install scriptc, check scriptc out beside light, or set QUICKJS_DIR" >&2
  exit 1
fi
# A cross target (LIGHT_TARGET, the compiler triple) builds with zig cc into native/out/<triple>/.
target="${LIGHT_TARGET:-}"
if [ -n "$target" ]; then
  out="$here/out/$target"
  cc=(zig cc -target "$target")
else
  out="$here/out"
  cc=("${CC:-cc}")
fi
lib="$out/libwcjs.a"
sources=(quickjs.c libregexp.c libunicode.c dtoa.c)
fresh=1
[ -f "$lib" ] || fresh=0
for s in "${sources[@]}"; do [ "$quickjs/$s" -nt "$lib" ] && fresh=0; done
[ "$here/wcjs.c" -nt "$lib" ] && fresh=0
[ "$here/build.sh" -nt "$lib" ] && fresh=0
if [ "$fresh" = 1 ]; then exit 0; fi
mkdir -p "$out/plain" "$out/renamed"
case "$(uname -s)" in Darwin) sym="s/^_//" ;; *) sym="" ;; esac
flags=(-std=gnu11 -O2 -funsigned-char -D_GNU_SOURCE -DQUICKJS_NG_BUILD -w -I"$quickjs")
# First pass: what the regex, Unicode and number code exports, and the hooks quickjs.c defines for it.
for s in "${sources[@]}"; do "${cc[@]}" "${flags[@]}" -c "$quickjs/$s" -o "$out/plain/${s%.c}.o"; done
{
  for o in libregexp libunicode dtoa; do nm -g --defined-only "$out/plain/$o.o" | awk 'NF==3{print $3}' | sed -e "$sym"; done
  nm -g --defined-only "$out/plain/quickjs.o" | awk 'NF==3{print $3}' | sed -e "$sym" | grep -E '^(lre_|cr_|unicode_)'
} | sort -u | awk '{print "#define " $1 " qjs_" $1}' > "$out/rename.h"
# Second pass: everything with those names prefixed, and the shim.
for s in "${sources[@]}"; do "${cc[@]}" "${flags[@]}" -include "$out/rename.h" -c "$quickjs/$s" -o "$out/renamed/${s%.c}.o"; done
"${cc[@]}" "${flags[@]}" -Wall -c "$here/wcjs.c" -o "$out/renamed/wcjs.o"
rm -f "$lib"
ar rcs "$lib" "$out/renamed"/*.o
echo "built $lib ($(du -h "$lib" | cut -f1), $(wc -l < "$out/rename.h") symbols renamed)"
