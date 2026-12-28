# packages

Light's packages, each `@lightstart/<folder>`. Beside the engine (`light`), the UI, server and tooling packages, these are what native apps of a kind share, imported by name and declared as `workspace:*`, in light's own workspace or in one that links light. `npm run verify:packages` runs their gates; `npm run verify` includes it.

| For | Packages, in dependency order |
|---|---|
| any native app | `lib`; `plugins`, `workspace`; `native` (node tooling: the native tasks of `light`) |
| terminal apps, on `@lightstart/light/native/tui` | `test`; `kernel`, `tui`; `tui-markdown`, `tui-image` |

| Package | What it is |
|---|---|
| `lib` | What the core's modules share, light-free: dynamic data narrowed to records, text and numbers, JSON written as text, files read and written whole, the paths a walk takes, a child process run to its end with its output capped, a watcher's closer and the latest-wins ticket, a log file and the command line, NDJSON lines, and the handler a native crash reports itself with. |
| `highlight` | Syntax tokenizers (JavaScript, CSS, HTML, Markdown), a line at a time with a carried state, and the registry of languages by file extension and fence name. |
| `plugins` | User plugins in a native app: an embedded QuickJS (scriptc's vendored quickjs-ng behind a C shim, linked through the FFI manifest in native/), the engine that evaluates and invokes a plugin's code with a time budget, a plugin's child process with its output batched, and the sources of a plugin folder. |
| `workspace` | A folder as a native app works in it: its files (git's view or a capped walk), its git state read without touching the index (status, branches, the log, a commit's files, a file at HEAD), what changed against a base, a tree of the files, a watcher batching the folder's changes, a file's lines read from an offset, and a controller holding the folder's snapshots for the views. |
| `native` | The tooling of a workspace of native apps and packages compiled by scriptc: build, run, selftest, test, coverage, typecheck, check and install. |
| `app` | A project's folders as an app: `defineApp`, the generated `.light` manifest, the web host that opens the store and mounts the root view, and the test helper. |
| `test` | What a member's tests share: the assertions that print what they check, and a headless screen for a light view. |
| `kernel` | The plugin kernel of a native app: plugins ordered by what they require, slash commands, named actions with default keys, layered keymaps, payload-less hooks, settings and kept state. |
| `tui` | What the terminal views of the packages share: the palette the process draws with, durations as the views write them, word wrap over styled runs, the windowed list in the palette's colors, and the clipboard. |
| `sqlite` | A synchronous SQLite driver over node:sqlite or a native shim, with JSON built in C. |
| `pty` | A program in a pseudo-terminal for a native app: start it, poll its output, write, resize, read its exit status, signal it and close; under node tests it runs the child under `script`. |
| `markdown` | One Markdown parser in classes: blocks (headings, paragraphs, fenced code, lists, quotes, rules, tables, raw HTML) and the inline nodes inside them; no rendering. |
| `tui-markdown` | Markdown as terminal lines: a line of prose to styled runs (emphasis, code, links, headings, lists, code blocks colored by the tokenizers), tables laid out in columns, and an optional image source that turns paragraph images into image rows or placeholders (targets on their runs, images in tables and headings left as text), over `@lightstart/markdown`. |
| `tui-image` | Images in terminal apps: a native PNG, JPEG, GIF and BMP decoder in its own process, an asynchronous `ImageStore` with an LRU pixel cache and transparent blending, `cellSize`, and the `ImageLoader` subclass for light's `<img>` (and image rows drawn by `tui-markdown`). |

A package never imports one after it in that order, nor an app. `lib` and `highlight` reach nothing of light; `kernel` reaches only the type of a key event.

## A member

- A `package.json` with `"type": "module"` and `"private": true`, and `exports` of `{ ".": "./index.ts", "./*": "./*" }`: every export target is a `.ts` file, which is what lets scriptc compile a bare import of a linked package as program source (a `.js` target would make it an npm package and fail the build).
- Every member and `@lightstart/light` it imports declared as `workspace:*`; `@lightstart/test` and `@types/node` are devDependencies. Imports are by name (`@lightstart/light/native/tui`, `@lightstart/light/native/tui/lines.ts`, `@lightstart/lib/json.ts`); a relative import never leaves the member.
- A `tsconfig.json` equal to `native/templates/tsconfig.json`: scriptc reads the one nearest an app's entry for the whole program, so every member typechecks under the same options.
- A `README.md`, and `test/*.test.ts`: plain scripts on `@lightstart/test/assert.ts`, run from the member's folder under node and natively, the outputs equal. A test's first line may be `// ffi: <manifest>` (it reaches native calls the manifest binds), `// node-only`, or `// native-only` on its first two lines beside the `// ffi:` header (it runs under scriptc alone, for a driver whose node sibling is a separate test).
- A `native` block for what the tools need: a package's prepare steps (`@lightstart/plugins` builds its QuickJS archive), an app's entry, binary, FFI manifest and selftests (`native/README.md`).
- The code follows light's rules for code that compiles statically (`light/native/README.md`) and light's comment rule: a JSDoc module header, JSDoc on an exported symbol or a JSDoc type, nothing else.

`light check --all` holds the members to this layout.

## A workspace that links light

An app's own repository links light beside it and lists light's packages as members, so its packages and apps import them by name:

```yaml
packages:
  - 'light'
  - 'light/packages/lib'
  - 'light/packages/plugins'
  - 'light/packages/workspace'
  - 'light/packages/kernel'
  - 'light/packages/tui'
  - 'light/packages/tui-markdown'
  - 'light/packages/test'
  - 'packages/*'
  - 'apps/*'
```

with `light` a symbolic link to light's checkout. The tools there (`light <command>`, from `@lightstart/native`) prepare light's packages with the members that depend on them and leave their tests and coverage to light's gates.
