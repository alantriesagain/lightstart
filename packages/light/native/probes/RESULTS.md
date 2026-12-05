# Probe results (2026-12-04T22:06Z, scriptc 0.5.0, node v25.3.0)

## p-a-dispatch: PASS
- coverage rc=0 static=64 (100%) fully=true deferred=false
- build rc=0 node rc=0 native rc=0 same output=true

## p-aa-fetch: FAIL
- coverage rc=0 static=36 (100%) fully=true deferred=true
- build rc=0 node rc=0 native rc=0 same output=true
```
native/probes/p-aa-fetch.js:52:1 SC2020 'listen with a runtime options object or pipe path' is part of the standard library types but has no scriptc lowering yet
    hint: pass the port as a number, the path as a string, or the options as an object literal — port, host, ipv6Only, and reusePort are the supported options
--- build
/home/alanleal/Projects/light/packages/light/native/probes/out/p-aa-fetch
This statement defers to run time: it throws where it runs, and a program that never reaches it runs as it does under Node.
  /home/alanleal/Projects/light/packages/light/native/probes/p-aa-fetch.js:52:1: SC2020: 'listen with a runtime options object or pipe path' is part of the standard library types but has no scriptc lowering yet
--- node
text 200 true hello
bytes 200 256 0 255
missing 404 false nope
unreachable rejects true
https failed fetch failed
done
--- native
text 200 true hello
bytes 200 256 0 255
missing 404 false nope
unreachable rejects true
https failed fetch failed
done
```

## p-ab-text: PASS
- coverage rc=0 static=21 (100%) fully=true deferred=false
- build rc=0 node rc=0 native rc=0 same output=true

## p-ac-process: PASS
- coverage rc=0 static=13 (100%) fully=true deferred=false
- build rc=0 node rc=0 native rc=0 same output=true

## p-ad-stdin-lines: PASS
- coverage rc=0 static=36 (100%) fully=true deferred=false
- build rc=0 node rc=0 native rc=0 same output=true

## p-ae-model: PASS
- coverage rc=0 static=1126 (100%) fully=true deferred=false
- build rc=0 node rc=0 native rc=0 same output=true

## p-af-controller: PASS
- coverage rc=0 static=2068 (100%) fully=true deferred=false
- build rc=0 node rc=0 native rc=0 same output=true

## p-ag-prop-signal: PASS
- coverage rc=0 static=207 (100%) fully=true deferred=false
- build rc=0 node rc=0 native rc=0 same output=true

## p-ah-classes-engine: FAIL
- coverage rc=0 static=750 (99%) fully=false deferred=true
- build rc=0 node rc=0 native rc=0 same output=true
```
theme/classes/rules.js:464:61 SC6001 converting this '{ arbitraryTypes: string[] | undefined; fractions: boolean | undefined; keywords: { [key: string]: string } | undefi ...' to '{ arbitraryTypes: string[] | undefined; fractions: boolean | undefined; keywords: { [key: string]: string } | undefi ...' copies it (a conversion to another layout builds a new object), while under Node both names refer to one object: a '{ arbitraryTypes: string[] | undefined; fractions: boolean | undefined; keywords: { [key: string]: string } | undefi ...' comes from untyped code (resolve.js:47), where a write or an identity comparison tells the copy from the object it was made from
    hint: keep the value at its own type ('{ arbitraryTypes: string[] | undefined; fractions: boolean | undefined; keywords: { [key: string]: string } | undefi ...') where it is passed or stored, or copy it explicitly (a spread, 'structuredClone') so that Node copies it too
theme/classes/rules.js:1028:45 SC6001 converting this '{ childSelector: unknown; decls: string[]; keyframes: unknown; order: number }' to '{ childSelector: null | string; decls: string[]; keyframes: null | string; order: number }' copies it (a conversion to another layout builds a new object), while under Node both names refer to one object: a '{ childSelector: null | string; decls: string[]; keyframes: null | string; order: number }' reaches untyped code (index.js:39), where a write or an identity comparison tells the copy from the object it was made from
    hint: keep the value at its own type ('{ childSelector: unknown; decls: string[]; keyframes: unknown; order: number }') where it is passed or stored, or copy it explicitly (a spread, 'structuredClone') so that Node copies it too
theme/classes/parse.js:124:12 SC2003 union conversion has no unambiguous layout mapping: expected 'null | { type: string; value: string } | { type: unknown; value: string }', got '{ type: string | undefined; value: string }' (each source arm needs an identical destination arm, a unique compatible record/array layout, or a shared literal discriminant selecting compatible layouts) — the record fits 2 arms by width and the union has no discriminant member to choose one
    hint: a union value is one arm at run time, and nothing in this record says which: type the slot with the record type itself (one record that declares every member), or give each arm a member with its own literal value
--- build

/home/alanleal/Projects/light/packages/light/theme/classes/rules.js:464:61 - warning SC6001: converting this '{ arbitraryTypes: string[] | undefined; fractions: boolean | undefined; keywords: { [key: string]: string } | undefi ...' to '{ arbitraryTypes: string[] | undefined; fractions: boolean | undefined; keywords: { [key: string]: string } | undefi ...' copies it (a conversion to another layout builds a new object), while under Node both names refer to one object: a '{ arbitraryTypes: string[] | undefined; fractions: boolean | undefined; keywords: { [key: string]: string } | undefi ...' comes from untyped code (resolve.js:47), where a write or an identity comparison tells the copy from the object it was made from

  463 |     if (r.negative && !options.negative) return null;
  464 |     const value = resolveSpacing(r.restBase, theme.spacing, options);
      |                                                             ^~~~~~~
  465 |     if (value === null) return null;

  hint: keep the value at its own type ('{ arbitraryTypes: string[] | undefined; fractions: boolean | undefined; keywords: { [key: string]: string } | undefi ...') where it is passed or stored, or copy it explicitly (a spread, 'structuredClone') so that Node copies it too

/home/alanleal/Projects/light/packages/light/theme/classes/rules.js:1028:45 - warning SC6001: converting this '{ childSelector: unknown; decls: string[]; keyframes: unknown; order: number }' to '{ childSelector: null | string; decls: string[]; keyframes: null | string; order: number }' copies it (a conversion to another layout builds a new object), while under Node both names refer to one object: a '{ childSelector: null | string; decls: string[]; keyframes: null | string; order: number }' reaches untyped code (index.js:39), where a write or an identity comparison tells the copy from the object it was made from

  1027 |     }
  1028 |     if (parsed.base.startsWith("[")) return arbitraryProperty(parsed.base);
       |                                             ^~~~~~~~~~~~~~~~~~~~~~~~~~~~~~
  1029 |     return null;

  hint: keep the value at its own type ('{ childSelector: unknown; decls: string[]; keyframes: unknown; order: number }') where it is passed or stored, or copy it explicitly (a spread, 'structuredClone') so that Node copies it too

2 warnings: the program compiled, but these sites can behave differently from Node.
--- node
s 0 | order 174 | font-style:italic
underline |  | medias 0 | order 176 | text-decoration-line:underline
line-through |  | medias 0 | order 178 | text-decoration-line:line-through
opacity-50 |  | medias 0 | order 449 | opacity:0.5
border |  | medias 0 | order 419 | border-width:1px
border-0 |  | medias 0 | order 419 | border-width:0px
hidden |  | medias 0 | order 20 | display:none
overflow-y-auto |  | medias 0 | order 137 | overflow-y:auto
items-center |  | medias 0 | order 104 | align-items:center
w-full |  | medias 0 | order 396 | width:100%
w-10 |  | medias 0 | order 396 | width:2.5rem
h-3 |  | medias 0 | order 397 | height:0.75rem
text-sm |  | medias 0 | order 403 | font-size:var(--text-sm)
truncate |  | medias 0 | order 157 | overflow:hidden;text-overflow:ellipsis;white-space:nowrap
text-primary/50 |  | medias 0 | order 404 | color:color-mix(in srgb, var(--color-primary) 50%, transparent)
dark:text-primary | dark | medias 0 | order 404 | color:var(--color-primary)
md:flex-1 | md | medias 1 | order 51 | flex:1 1 0%
hover:underline | hover | medias 0 | order 176 | text-decoration-line:underline
nope-xyz |  | null
200 distinct compiles: 200 rules, fast
200 memoized compiles: fast
--- native
s 0 | order 174 | font-style:italic
underline |  | medias 0 | order 176 | text-decoration-line:underline
line-through |  | medias 0 | order 178 | text-decoration-line:line-through
opacity-50 |  | medias 0 | order 449 | opacity:0.5
border |  | medias 0 | order 419 | border-width:1px
border-0 |  | medias 0 | order 419 | border-width:0px
hidden |  | medias 0 | order 20 | display:none
overflow-y-auto |  | medias 0 | order 137 | overflow-y:auto
items-center |  | medias 0 | order 104 | align-items:center
w-full |  | medias 0 | order 396 | width:100%
w-10 |  | medias 0 | order 396 | width:2.5rem
h-3 |  | medias 0 | order 397 | height:0.75rem
text-sm |  | medias 0 | order 403 | font-size:var(--text-sm)
truncate |  | medias 0 | order 157 | overflow:hidden;text-overflow:ellipsis;white-space:nowrap
text-primary/50 |  | medias 0 | order 404 | color:color-mix(in srgb, var(--color-primary) 50%, transparent)
dark:text-primary | dark | medias 0 | order 404 | color:var(--color-primary)
md:flex-1 | md | medias 1 | order 51 | flex:1 1 0%
hover:underline | hover | medias 0 | order 176 | text-decoration-line:underline
nope-xyz |  | null
200 distinct compiles: 200 rules, fast
200 memoized compiles: fast
```

## p-ai-theme-tokens: PASS
- coverage rc=0 static=239 (100%) fully=true deferred=false
- build rc=0 node rc=0 native rc=0 same output=true

## p-aj-ts-controller: PASS
- coverage rc=0 static=1715 (100%) fully=true deferred=false
- build rc=0 node rc=0 native rc=0 same output=true

## p-ak-ts-model: PASS
- coverage rc=0 static=1086 (100%) fully=true deferred=false
- build rc=0 node rc=0 native rc=0 same output=true

## p-al-window-move: PASS
- coverage rc=0 static=6 (100%) fully=true deferred=false
- build rc=0 node rc=0 native rc=0 same output=true

## p-am-row-class: PASS
- coverage rc=0 static=1722 (100%) fully=true deferred=false
- build rc=0 node rc=0 native rc=0 same output=true

## p-an-json-big-string: PASS
- coverage rc=0 static=11 (100%) fully=true deferred=false
- build rc=0 node rc=0 native rc=0 same output=true

## p-b-host: PASS
- coverage rc=0 static=77 (100%) fully=true deferred=false
- build rc=0 node rc=0 native rc=0 same output=true

## p-d-signals: FAIL
- coverage rc=0 static=180 (100%) fully=true deferred=false
- build rc=0 node rc=0 native rc=1 same output=false
```

--- build
/home/alanleal/Projects/light/packages/light/native/probes/out/p-d-signals
--- node
diamond 2/10 3/20 | batch 2/10 3/20 5/40 | disposed 3 subs=0 | peek 50 lazy=false | string computed X | subscribe x,z | readonly getter
--- native
Uncaught TypeError: r._schedule is not a function
```

## p-g1-generic-class: PASS
- coverage rc=0 static=22 (100%) fully=true deferred=false
- build rc=0 node rc=0 native rc=0 same output=true

## p-g2-generic-subclass: FAIL
- coverage rc=0 static=24 (100%) fully=true deferred=false
- build rc=1 node rc=0 native rc=-1 same output=false
```

--- build
/home/alanleal/Projects/light/packages/light/native/probes/p-g2-generic-subclass.js:26:1 - error SC9001: internal compiler error: class Lazy%7b0900435aeb: generic family "Lazy" has an incompatible prefix — please report this

  25 |  */
  26 | class Lazy extends Box {
     | ^~~~~~~~~~~~~~~~~~~~~~~~
  27 |   /** @param {() => T} fn */

/home/alanleal/Projects/light/packages/light/native/probes/p-g2-generic-subclass.js:26:1 - error SC9001: internal compiler error: class Lazy%ead617c16538: generic family "Lazy" has an incompatible prefix — please report this

  25 |  */
  26 | class Lazy extends Box {
     | ^~~~~~~~~~~~~~~~~~~~~~~~
  27 |   /** @param {() => T} fn */

2 errors.
--- node
42 ab 42 true
--- native
(build failed)
```

## p-g3-nongeneric-base: PASS
- coverage rc=0 static=45 (100%) fully=true deferred=false
- build rc=0 node rc=0 native rc=0 same output=true

## p-g4-generic-composition: FAIL
- coverage rc=0 static=23 (100%) fully=true deferred=false
- build rc=0 node rc=0 native rc=1 same output=false
```

--- build
/home/alanleal/Projects/light/packages/light/native/probes/out/p-g4-generic-composition
--- node
42 ab true
--- native
Uncaught TypeError: expected number at $, got string
```

## p-h-queue: PASS
- coverage rc=0 static=87 (100%) fully=true deferred=false
- build rc=0 node rc=0 native rc=0 same output=true

## p-i-handlers: PASS
- coverage rc=0 static=65 (100%) fully=true deferred=false
- build rc=0 node rc=0 native rc=0 same output=true

## p-j-map-entries: PASS
- coverage rc=0 static=225 (100%) fully=true deferred=false
- build rc=0 node rc=0 native rc=0 same output=true

## p-k-map-union: PASS
- coverage rc=0 static=38 (100%) fully=true deferred=false
- build rc=0 node rc=0 native rc=0 same output=true

## p-l-char-assign: PASS
- coverage rc=0 static=16 (100%) fully=true deferred=false
- build rc=0 node rc=0 native rc=0 same output=true

## p-m-dispatch-unknown: PASS
- coverage rc=0 static=33 (100%) fully=true deferred=false
- build rc=0 node rc=0 native rc=0 same output=true

## p-n-alloc: FAIL
- coverage rc=0 static=55 (100%) fully=true deferred=false
- build rc=0 node rc=0 native rc=0 same output=false
```

--- build
/home/alanleal/Projects/light/packages/light/native/probes/out/p-n-alloc
--- node
one-field class: 14.4 ms
seven-field class: 24.8 ms
three-level subclass with an array field: 28.5 ms
two-level subclass with an array field: 11.5 ms
object literal: 5.7 ms
small array: 6.9 ms
one-field class, dropped: 29.2 ms
empty array field only: 6.7 ms
--- native
one-field class: 4.2 ms
seven-field class: 5.7 ms
three-level subclass with an array field: 25.1 ms
two-level subclass with an array field: 12.3 ms
object literal: 3.3 ms
small array: 8.7 ms
one-field class, dropped: 0.7 ms
empty array field only: 6.5 ms
```

## p-o-subclass-field: PASS
- coverage rc=0 static=52 (100%) fully=true deferred=false
- build rc=0 node rc=0 native rc=0 same output=true

## p-p-override: PASS
- coverage rc=0 static=63 (100%) fully=true deferred=false
- build rc=0 node rc=0 native rc=0 same output=true

## p-q-override-order: PASS
- coverage rc=0 static=63 (100%) fully=true deferred=false
- build rc=0 node rc=0 native rc=0 same output=true

## p-r-virtual-site: PASS
- coverage rc=0 static=62 (100%) fully=true deferred=false
- build rc=0 node rc=0 native rc=0 same output=true

## p-s-leaf-class: PASS
- coverage rc=0 static=39 (100%) fully=true deferred=false
- build rc=0 node rc=0 native rc=0 same output=true

## p-t-ffi: PASS
- coverage rc=0 static=57 (100%) fully=true deferred=false
- build rc=0 node rc=0 native rc=0 same output=true

## p-u-crypto: PASS
- coverage rc=0 static=9 (100%) fully=true deferred=false
- build rc=0 node rc=0 native rc=0 same output=true

## p-v-http: FAIL
- coverage rc=0 static=39 (100%) fully=true deferred=true
- build rc=0 node rc=0 native rc=0 same output=true
```
native/probes/p-v-http.js:49:1 SC2020 'listen with a runtime options object or pipe path' is part of the standard library types but has no scriptc lowering yet
    hint: pass the port as a number, the path as a string, or the options as an object literal — port, host, ipv6Only, and reusePort are the supported options
--- build
/home/alanleal/Projects/light/packages/light/native/probes/out/p-v-http
This statement defers to run time: it throws where it runs, and a program that never reaches it runs as it does under Node.
  /home/alanleal/Projects/light/packages/light/native/probes/p-v-http.js:49:1: SC2020: 'listen with a runtime options object or pipe path' is part of the standard library types but has no scriptc lowering yet
--- node
page: <!doctype html><p>héllo index.html</p>
200 text/html; charset=utf-8
json: {"name":"@lightstart/light"}
200 application/json
outside: not found
404 text/plain
closed
--- native
page: <!doctype html><p>héllo index.html</p>
200 text/html; charset=utf-8
json: {"name":"@lightstart/light"}
200 application/json
outside: not found
404 text/plain
closed
```

## p-w-sync-fs: PASS
- coverage rc=0 static=30 (100%) fully=true deferred=false
- build rc=0 node rc=0 native rc=0 same output=true

## p-x-watch-many: PASS
- coverage rc=0 static=36 (100%) fully=true deferred=false
- build rc=0 node rc=0 native rc=0 same output=true

## p-y-json-shapes: PASS
- coverage rc=0 static=53 (100%) fully=true deferred=false
- build rc=0 node rc=0 native rc=0 same output=true

## p-z-spawn-kill: PASS
- coverage rc=0 static=31 (100%) fully=true deferred=false
- build rc=0 node rc=0 native rc=0 same output=true
