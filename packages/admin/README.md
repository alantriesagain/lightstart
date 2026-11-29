# @lightstart/admin

A project admin that is its own light app. `light serve` generates it into
`.light/admin` and serves it under `/admin`, beside the project's own site; the
site's `.light/app` and its build never contain it. The admin exports the slots
a tool fills and a page API for the project's files, an undo stack and dialogs,
and it mounts a guarded dev file API under `/__admin`.

```js
// src/admin.js
import { defineAdmin } from "@lightstart/admin";

export default defineAdmin({
  title: "Site admin",
  folders: ["social"],
  tools: { social: { feed: "home" } },
});
```

Both `src/admin.ts` and `src/admin.js` is an error naming both, as an app has one
`src/app` module. A project with no `src/admin`, or with `folders: []`, lets the
admin read and write nothing.

## defineAdmin

| Field | What |
|---|---|
| `title` | The shell's title; `"Admin"` when absent |
| `folders` | Project-relative folders the admin may read and write |
| `tools` | Per-tool settings, a record of plain-data records; `{}` when absent |

A folder is relative, with forward slashes, no `..`, no leading slash, no
control characters, and no segment that is a dotfile or `.git`, `node_modules`,
`.light` or `.deployed`. `defineAdmin` checks them when the module loads, and the
server checks every path again.

`tools` names each tool's settings. Every tool is a record of settings, and every
setting has to survive `JSON.stringify` unchanged: strings, finite numbers,
booleans, nulls, arrays and plain objects. A function, symbol, `undefined`, a
non-finite number, or a class instance such as a `Date` or a `Map` is refused when
the config loads, naming the tool and setting.

## The admin app

`packages/admin/app/` is a light web app in the shape `light new web` gives a
project:

| File | What |
|---|---|
| `app.ts` | `defineApp({ name: "admin", title: "Admin", host: "web", base: "/admin", layout: "admin-shell", scheme: "system" })` |
| `routes.ts` | `"/"` answers `admin-home`; top-level routes get the app's `admin-shell` layout |
| `views/app-root.ts` | The root view: an `<app-container>` |
| `views/admin-shell.ts` | The layout: title, sidebar, routed view, palette, notifications, dialogs |
| `views/admin-home.ts` | The landing page, the sections as cards |
| `index.html` | Loads `/.light/admin/main.ts` and `/admin/assets/styles.css` |
| `styles.css` | The generated components' stylesheet, then the shell's and home's |

Its base is `/admin`, so its routes are admin-app paths (`/` and `/tool`) and
links, navigation and `currentRoute` stay under `/admin` without any view
rewriting them. The header title comes from the session's config.

## How it is generated and served

A project that depends on `@lightstart/admin` gets two hooks and a serve
extension. `serve:before` and `serve:file-changed` generate the app with
`generate(project, { app: { name: "admin", src, extensionKey: "admin", extensionDirs: [<project>/src/admin] } })`
before serving and after a change under `src/` (its `src/admin` config and
`src/admin/` tools), this package's own `app/`, or a tool's file any watched
folder reports. The generation writes `.light/admin/app.ts` and
`.light/admin/main.ts`; the source folder is the package's link inside the
project, so the generated imports stay under the project.

The serve extension mounts the page and its own files:

- `api.shell("/admin", <package>/app/index.html)` answers `/admin` and
  `/admin/...` with the admin's HTML, the merged importmap and, under
  `--watch`, the reload client. That is the project's map, so a tool
  declaring a `light` field has its own dependencies mapped there too.
- `api.root("/admin/assets", <package>/app)` serves its stylesheet and view
  styles with the dev pipeline's TypeScript stripping and specifier rewriting.

A release build never sees any of it: `.light/admin` is generated on the dev
server only, and the project's own `.light/app` never imports the admin or a
tool.

The admin app draws its icons from Lucide, which this package depends on (`@iconify-json/lucide`), so a project needs no icon set of its own for it. A tool names Lucide icons.

## Writing a tool

A project can add a tool of its own without making it a package: each top-level
file in `src/admin/` (beside `src/admin.js` or `src/admin.ts`) is a tool, and
default-exports `defineExtension(...)`. A file named `<name>.dev.js` (or
`.dev.ts`) is left out of a release. Only the folder's top-level files are
tools; a tool's helpers and views live in a subfolder such as
`src/admin/<name>/` and are imported by the tool's file.

```js
// src/admin/review.js
import { defineExtension } from "@lightstart/app";
import { adminSections } from "@lightstart/admin";
import "./review/review-page.js";

export default defineExtension({
  name: "review",
  fills: [adminSections.entry({ id: "review", title: "Review", icon: "check", path: "/review" })],
  routes: { "/review": { name: "review", view: "review-page" } },
});
```

A project tool's views are app views, not package tags: the module registers its
tag with `View.register` (or `View.define`) like a `src/views/` file, and the
tool's file imports it for that side effect. The generation scans `src/admin/`
recursively for the tags and icons those views write, so a `lc-*` tag a project
tool uses is defined for the admin app too.

A tool from a package is a dependency. Its `package.json` names the admin extension it
provides:

```json
{
  "name": "@example/tool",
  "type": "module",
  "light": { "admin": "./extension.ts", "tags": "tags.json" }
}
```

Its default export is `defineExtension(...)` from `@lightstart/app`. The routes
it adds are the admin app's paths (`/tool`, not `/admin/tool`), and they lay out
in `admin-shell` by the app's default layout. It fills the three slots this
package exports:

```ts
import { defineExtension } from "@lightstart/app";
import { navigate } from "@lightstart/app/web";
import { adminCommands, adminHeader, adminSections } from "@lightstart/admin";

export default defineExtension({
  name: "social",
  fills: [
    adminSections.entry({ id: "social", title: "Social", icon: "calendar", path: "/social", order: 10 }),
    adminCommands.entry({ id: "social-new", title: "New post", icon: "plus", run: () => navigate("/social") }),
    adminHeader.entry({ id: "social-status", tag: "social-status-chip" }),
  ],
  routes: { "/social": { name: "social", view: "social-page" } },
});
```

`adminSections` holds `{ id, title, icon, path, order? }`: the sidebar entries,
with `path` an admin-app path. `adminCommands` holds
`{ id, title, icon?, run(): unknown, order? }`: the palette's commands.
`adminHeader` holds `{ id, tag, order? }`: the shell draws the custom element
named by `tag` after the title. The shell marks the current section from
`currentRoute`, opens the palette with Ctrl/Cmd+K, and runs the chosen command.

Its views are ordinary `@lightstart/light` views: either a package `tags.json`
that the generation defines, or modules its extension imports for their side
effect. A `light.tags` table is scanned for the tags the app writes, so a tool's
`lc-*` uses are defined too.

A tool's code reads and writes the project through `files`, wraps edits in
`history.snapshot`, asks the reader through `dialogs`, and reads its own
settings with `toolConfig(name)`.

A tool package may add `"devOnly": true` beside `light.admin`, or an extension
may live under a dev-only dependency: the generation leaves it out of a release
(`generate(..., { app, dev: false })`) just as it leaves a dev-only app
extension out of the site.

## Tool server routes

A tool that needs the server can answer its own HTTP routes on `light serve`, so
a key stays on the server, a download is proxied, or a local program runs. A
package declares the module beside its admin extension; a project tool has a
sibling `src/admin/<name>.server.js` (or `.ts`):

```json
{
  "name": "@example/stock",
  "type": "module",
  "light": { "admin": "./extension.js", "adminServer": "./server.js" }
}
```

The module default-exports `defineAdminServer((ctx) => app)` from
`@lightstart/admin/node`, where `app` is an `@lightstart/server` `App`:

```js
import { defineAdminServer } from "@lightstart/admin/node";
import { App, text } from "@lightstart/server";

export default defineAdminServer((ctx) =>
  new App().get("/search", async (c) => {
    const key = ctx.env("STOCK_API_KEY");
    if (key === undefined) return text("No key", 500);
    return text(await search(c.query("q") ?? "", key));
  }),
);
```

`ctx` carries `projectDir`, `name` (the package name without its scope, or the
file name before `.server`), `config` (the tool's entry in
`defineAdmin({ tools })`), `env(key)` (`process.env` first, then the project's
`.env`), and `resolve(path)` (a project path kept inside the allowed folders by
`resolveAdminPath`).

`light serve` mounts each tool at `/__admin/tools/<name>/`; the app sees paths
relative to that prefix. Every request there passes the file API's guards: a
loopback or bind host, the session token header on every method, the
cross-origin `Origin` and `Sec-Fetch-Site` refusals, and the body limit. A
module that throws while loading is reported in the serve log, its routes answer
500 with the message, and the rest of the admin keeps working. Nothing is
mounted in a release build. A server module loads once per `light serve`;
restart it after editing one.

A page calls a tool with `toolFetch(name, path, init?)`, which adds the token
from the session it already holds and resolves `path` against
`/__admin/tools/<name>/`:

```ts
import { toolFetch } from "@lightstart/admin";

const response = await toolFetch("stock", "search?q=mountains");
```

`GET /__admin/session` answers `serverTools` with the tools that have a server,
and `adminConfig.value?.serverTools` carries the same list once the session
loads, so a page shows such a feature only where the server is there.

## files

`files` reads and writes project-relative paths inside the allowed folders:

```ts
import { files } from "@lightstart/admin";

const source = await files.read("social/post.md");     // string | null
const blob = await files.readBlob("social/cover.png"); // Blob | null
await files.write("social/post.md", source ?? "");
await files.delete("social/draft.md");
const rows = await files.list("social"); // FileEntry[], [] when missing
if (await files.exists("social/post.md")) { /* ... */ }
files.changed.value; // bumps after every write or delete
```

`FileEntry` is `{ path, name, kind: "file" | "dir", size, modified }`, sorted by
name. Each method validates its path before any request. The backend is
pluggable with `configureFiles(backend: FilesBackend)`; the default is the dev
file API below. A later GitHub backend implements the same interface.

`changed` is a light signal. It bumps after a write or delete through `files`,
and when the dev server's reload websocket reports a file change inside an
allowed folder; another site cannot fake the message because the API's token
stays in memory and is never in storage.

## history

`history` is an undo stack over `files`:

```ts
import { history } from "@lightstart/admin";

await history.snapshot(["social/post.md"], "edit post", async () => {
  await files.write("social/post.md", next);
});

await history.undo();
await history.redo();
history.canUndo.value; // signal
history.canRedo.value; // signal
history.labels();      // ["edit post"]
```

A snapshot records each path before and after `fn` and pushes one step, so undo
and redo write the recorded contents back. A step whose files changed outside
the stack since it was taken still restores exactly what it recorded.

## dialogs

```ts
import { dialogs } from "@lightstart/admin";

dialogs.message("Saved", { kind: "info" });        // a toast
const ok = await dialogs.confirm("Delete it?", { danger: true });
const name = await dialogs.prompt("Name", { value: "Untitled" });
dialogs.notify({ title: "Render done", kind: "success" });
```

`confirm` and `prompt` are drawn by the admin shell; `message` uses
`@lightstart/components`' toast queue; `notify` adds to the header's
notification list.

## The loaded config

The session's title, folders and per-tool settings are page state:

```ts
import { adminConfig, toolConfig } from "@lightstart/admin";

adminConfig.value;        // { title, folders, tools } | null until the session loads
toolConfig("social");     // that tool's settings, or {} before the load or when it has none
```

`adminConfig` is null until `/__admin/session` answers. `toolConfig(name)` reads
one tool's record from it, so a tool reads its own settings after the shell has
loaded the session.

## The dev file API

`light serve` mounts the API under `/__admin` through the package's
`cli/extend/serve.ts`:

| Request | Answer |
|---|---|
| `GET /__admin/session` | `{ token, folders, title, tools, serverTools }` |
| Any `/__admin/tools/<name>/...` | The tool's own app, behind the same host, token, origin and body guards |
| `GET /__admin/files?path=` | The file with a guessed content type, or 404 |
| `PUT /__admin/files?path=` | Writes the body as bytes, making the parent folders |
| `DELETE /__admin/files?path=` | Deletes the file |
| `GET /__admin/list?path=` | The entries, or `[]` when the folder is missing |

The security is part of the API:

- The `Host` header's hostname must be `localhost`, `127.0.0.1` or `[::1]`, or
  the bind host a caller passes as `serverHost`; anything else is 403. This
  defeats DNS rebinding.
- `GET` of a file or listing, and every `PUT` or `DELETE`, needs
  `x-light-admin-token` equal to the session's token. The token is 32 random
  bytes per server start, compared in constant time. The session call itself
  needs no token, but it rejects a cross-origin `Origin` and any
  `Sec-Fetch-Site` other than `same-origin` (or absent). The API never sends
  `Access-Control-Allow-Origin`.
- Every path is resolved against the project and must stay inside one allowed
  folder, including through symlinks (`realpath` of the nearest existing
  parent). `..`, absolute paths, and writes into `.git`, `node_modules`,
  `.light` and `.deployed` are refused.
- A body over 200 MiB (`ADMIN_BODY_LIMIT`) is 413.
- Writes are atomic: a temp file in the same folder, then a rename.

The page reads `/__admin/session` once and keeps the token in memory. A tool's
own routes sit under `/__admin/tools/<name>/` and run the same checks, with the
session token needed on every method.

## Later

- A GitHub backend implementing `FilesBackend`, so `files` writes commits
  through GitHub's API instead of the dev file API.
- A deployed admin with GitHub sign-in, reading the same project paths.
