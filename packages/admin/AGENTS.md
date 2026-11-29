# Working on @lightstart/admin

What the package is and how to use it: [README.md](README.md). This file is what a change to it has to keep.

## Layout

| Where | What |
|---|---|
| `index.ts` | `defineAdmin` and `AdminConfig`, and the page API re-exported (`files`, `history`, `dialogs`, the slots and their item types) |
| `app/app.ts` | The admin app's `defineApp`: name `admin`, `base: "/admin"`, `layout: "admin-shell"` |
| `app/routes.ts` | The admin app's routes: `"/"` answers `admin-home` |
| `app/index.html` | The admin's page: `/.light/admin/main.ts` and `/admin/assets/styles.css` |
| `app/styles.css` | The generated components' stylesheet, then the shell's and home's |
| `app/views/app-root.ts` | The root view, an `<app-container>` |
| `app/views/admin-shell.ts`, `app/views/admin-home.ts` | The layout and landing views, each registering its tag |
| `slots.ts` | `adminSections` (`admin.sections`), `adminCommands` (`admin.commands`) and `adminHeader` (`admin.header`), their `AdminSection`/`AdminCommand`/`AdminHeaderItem` shapes |
| `paths.ts` | `pathProblem`, `assertPath` and `withinFolder`: the path rules the page and the server share |
| `config.ts` | `toolsProblem`, `validateTools` and `toolsOf`: the plain-data rules for per-tool settings |
| `files.ts` | `files` (`read`, `readBlob`, `write`, `delete`, `list`, `exists`, `changed`), `FilesBackend`, `DevFilesBackend`, `configureFiles` and `loadAdminSession` |
| `history.ts` | `history.snapshot`/`undo`/`redo`, `canUndo`/`canRedo` and `labels` |
| `state.ts` | `adminConfig` (`AdminPageConfig`), `toolConfig`, `adminTitle`, the `notifications` signal and the open flag |
| `dialogs.ts` | `dialogs.message`/`confirm`/`prompt`/`notify`, the `activeDialog` signal and `settle` |
| `cli/extend/serve.ts` | Generates the admin app, mounts `/admin` and `/admin/assets`, and the guarded dev file API |
| `cli/hooks/serve.before.ts`, `cli/hooks/serve.file-changed.ts` | Generate the admin app before serving and after a change that can affect it |
| `node/app.ts` | `adminAppSource`, `adminAppSourceIn` and `generateAdmin`: the one place the folder, name and extension key live |
| `node/config.ts` | `adminPathOf`, `readAdmin`, `validateFolders`, `adminTitleOf`, `adminFoldersOf` and `adminToolsOf` |
| `node/serve.ts` | `createAdminApp`, `resolveAdminPath`, `newAdminToken`, `ADMIN_BODY_LIMIT` and the guard |
| `node/tools.ts` | `defineAdminServer`, `adminServerContext`, `discoverToolServers`, `loadToolServer` and `toolServerErrorApp`: a tool's own routes under `/__admin/tools/<name>/` |
| `node/index.ts` | The `@lightstart/admin/node` entry |
| `test/` | Plain scripts on `@lightstart/test/assert.ts`; `test/browser/admin.browser.test.ts.tpl` is copied into a temp fixture and run by `test/admin.browser.test.ts` |

## Rules the sources keep

- The admin is a separate app, not the project's extension: `package.json` has no `light.extension`, `light.devOnly` or `light.tags`, and its views belong to `app/views/`.
- `generate(project, { app: { name: "admin", src, extensionKey: "admin" } })` reads `app/`; the source is the project's link when it has one (`adminAppSourceIn`), so generated imports stay under the project.
- A tool is a dependency whose `package.json` says `"light": { "admin": "<module>", ... }`; its routes are admin-app paths (`/tool`, not `/admin/tool`) and get `admin-shell` from the app's default layout. `devOnly` leaves it out of a release. A project's own top-level `src/admin/<name>.js` (or `.ts`) files are tools too, passed as `extensionDirs: [<project>/src/admin]`; their views are app views (`View.register`/`View.define`) and their written tags and icons are scanned recursively. A `<name>.server.js` (or `.ts`) is a server module, not an extension, and the generation leaves it out of the admin app.
- A tool's server module is a package's `light.adminServer` beside `light.admin`, or a project tool's sibling `<name>.server.js` (or `.ts`); it default-exports `defineAdminServer((ctx) => app)`. Its name is the package name without its scope, or the file name before `.server`. Only `light serve` loads and mounts it, at `/__admin/tools/<name>/`, behind the file API's host, token, origin and body guards; a module that throws is logged and its routes answer 500 while files keep working. A release never mounts one.
- `src/admin.ts` or `src/admin.js`, exactly one (both is an error naming both), default-exports `defineAdmin({ title?, folders, tools? })`; a project with neither allows nothing. `tools` is a record of records of plain JSON data, checked by `config.ts` in the page and in `node/config.ts`.
- Every folder and every path follows `paths.ts`: relative, forward slashes, no `..`, no leading slash, no control characters, no dotfile, no `.git`, `node_modules`, `.light` or `.deployed`.
- The server resolves every path inside an allowed folder after symlinks, and refuses a non-loopback host, a wrong token on a file or listing request, a cross-origin session, and a body over 200 MiB. It never sends `Access-Control-Allow-Origin`. Writes are a temp file and a rename.
- The page validates paths before a request and keeps the token in memory only. `changed` bumps after a write, a delete, and a dev-server file change inside an allowed folder.
- `history` records the paths before and after `fn` and restores exactly those contents; an outside change does not stop a recorded step from restoring.
- The shell draws `adminSections.items`, reads the current section from `currentRoute`, and draws the dialog and toast outlets. It draws each `adminHeader.items` entry as the custom element its `tag` names, after the title and in order.
- The admin app's `index.html` and stylesheet use root-absolute URLs, because the page answers `/admin/...` paths; the stylesheet comes from `/admin/assets/`.
- Comments are a JSDoc module header and JSDoc on exported symbols, nothing else.
- TypeScript with erasable syntax only; no `any`; the package ships its sources and needs no build step.

## Contracts others depend on

| Contract | Who relies on it |
|---|---|
| `defineAdmin`, `AdminConfig` and its `title`/`folders`/`tools` | a project's `src/admin.ts` (or `.js`) |
| The admin app, its `app/` folder and `base: "/admin"` | the serve hooks and extension, and the tests |
| A package's `"light": { "admin": "<module>" }` and `devOnly` | the app generation, for a tool |
| `adminSections`, `adminCommands`, `adminHeader`, `AdminSection`, `AdminCommand` and `AdminHeaderItem` | a tool filling them |
| `files`, `FilesBackend`, `FileEntry`, `changed` and `configureFiles` | a tool, and a later GitHub backend |
| `defineAdminServer`, `AdminServerContext`, `discoverToolServers`, `loadToolServer` and `toolServerErrorApp` | a tool's server module, and the serve extension |
| `toolFetch` and `serverTools` in `AdminSession`/`AdminPageConfig` | a page calling a tool's routes |
| `history` and its `snapshot`/`undo`/`redo` | a tool with edits |
| `dialogs`, `activeDialog`, `notify` and `notifications` | a tool asking the reader, and the shell drawing it |
| `adminConfig`, `AdminPageConfig` and `toolConfig` | a tool reading its settings after the session loads |
| `GET /__admin/session` (`{ token, folders, title, tools, serverTools }`), `GET|PUT|DELETE /__admin/files`, `GET /__admin/list`, `/__admin/tools/<name>/...` and `x-light-admin-token` | the default backend, a tool's server routes, and a test of the API |

## Gates

From the repository root:

```bash
light check --all
light typecheck @lightstart/admin
light test @lightstart/admin
light test @lightstart/app
light test @lightstart/dev
```
