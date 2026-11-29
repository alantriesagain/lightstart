# @lightstart/backend

A self-hosted backend for an app over one SQLite file. Model schemas make the
tables; views are SQL reads; procedures are synchronous writes inside one
transaction; sign-in is `@lightstart/auth`; the HTTP surface is a
`@lightstart/server` app, so it runs under node or a scriptc binary with the
native driver.

| Path | Runs in | Holds |
|---|---|---|
| `page/client.ts`, `page/adapter.ts` | page or model worker | the HTTP client, and the `server` store adapter over it |
| `engine/` | server | views, procedures, live, stamps and input checks; it reaches the app only through the `policy` it is handed |
| `server/` | server | `createBackend` and its node and native entries, the HTTP app over `@lightstart/auth`, the `$permissions` policy, and the project wiring |
| `cli/extend/serve.ts` | dev server | the `/db` and `/api/auth` mounts under `light serve` |

## Open a backend

```ts
import T from "@lightstart/light/types";
import { createNodeBackend } from "@lightstart/backend/node";
import { defineView, defineProcedure } from "@lightstart/backend/server";

const backend = await createNodeBackend({
  dbPath: "app.db", // or db: Database.open(":memory:")
  models: {
    event: { title: T.string({ required: true }), $permissions: { read: "public", create: "none" } },
    rsvp: {
      eventId: T.string({ required: true, index: true }),
      name: T.string({ required: true }),
      state: T.string({ defaultValue: "yes" }),
      userId: T.string({ index: true }),
      $permissions: { read: "owner", create: "owner", write: "owner", delete: "owner", ownerField: "userId" },
    },
  },
  views: [
    defineView({
      name: "public_rsvp",
      sql: "SELECT id, eventId, name, state FROM rsvp WHERE eventId = :eventId AND state != 'hidden'",
      params: { eventId: T.string({ required: true }) },
      auth: "public",
    }),
  ],
  procedures: [
    defineProcedure({
      name: "rsvp.set_state",
      input: { id: T.string({ required: true }), state: T.string({ required: true }) },
      auth: "user",
      writes: ["rsvp"],
      run: (tx, input) => tx.models.rsvp.edit(input.id, { state: input.state }),
    }),
  ],
});
```

`backend` carries `db`, `store`, `writer` (the `SqlWriter` procedures write
through), `stamp(reads)` (what the backend has written to those models, as
text: equal stamps mean an unchanged answer, which is what view ETags and a
server-rendered page's are made of), `models`, `views`, `procedures`, `live`,
`app`, `runView(name, params, user)`, `runProcedure(name, input, user)` and
`close()`. `store` is the ordinary light store, for server code that is not a
procedure.

`createNodeBackend` is `createBackend` with `@lightstart/sqlite/node` as the
driver. A native build passes `db` (native driver) to `createBackend`, which
imports no driver of its own.

## Views

Every model gets a view named after it. Its authorisation follows
`$permissions.read`: `public` is open, `auth` needs a session, `owner`/`self`
adds `ownerField = :authId` (unless the user is an admin), and `none`, or a
model that declares no `read`, gets no view. A declared view replaces the
generated one by name.

A view's `sql` binds its client parameters from `params` descriptors, plus
`:auth.id` and `:auth.role` when it uses them. `ownerField` on a custom view
wraps its SQL and scopes it the same way. The answer is the SQLite driver's
`json()` text, so no JavaScript row objects are built for a read.

```http
GET /db/v/<view>?<params>
```

An `If-None-Match` with the view's current write counters answers `304`
(the global version when the view names no `reads`).

A generated view selects only readable columns: `protected: true` fields are
never returned, and an anonymous reader is limited to `$permissions.public`
when declared. `_where` and `_order` may name only those columns, and a
non-admin `_limit` is capped at 100. It also takes `_where` (JSON), `_order`,
`_limit` and `_offset`; add `_total=1` for `{ rows, total }` and `_count=1` for
`{ count }`. That is how the client's model api maps `Model.x.query`, `get`
and `count` onto the view.

## Procedures

A procedure is `run(tx, input, auth)` inside one `BEGIN IMMEDIATE`
transaction. It must be synchronous: a promise is refused, because an await
inside a transaction would let another request into it.

- `tx.sql\`SELECT ...\`` with values as `?` parameters, and `tx.query` /
  `tx.run` for a statement built as text.
- `tx.models[model].add/edit/remove/get/query/count` are the schema-aware
  synchronous api. The writes are light's `SqlWriter` (`@lightstart/light/model/sql`),
  the store's own pipeline run at once: `$hooks` (synchronous, with `ctx.store`
  and `ctx.user`), ids, defaults, required fields and types, immutable fields,
  then `model:changed`, held with the after hooks until the commit. The backend
  adds `$permissions`, owner stamping on create, and owner locking on edit.
- `tx.after(fn)` runs after the commit.
- A returned value is the JSON body; a thrown `HttpError` keeps its status.

A model gets `add`, `edit` and `remove` procedures only for the operations its
`$permissions` declares. A model without a `$permissions` block gets no
generated writes. A declared procedure replaces one by name.

A model's `$serverPolicy` runs its async `beforeCreate/Update/Remove` and
`afterCreate/Update/Remove` phases around the generated procedures. Pass the
module in `policies: { name: module }`. A `before` phase may return an object
to merge into the data, `false` for a 403, or a `Response` to answer as it is;
an `after` phase runs after the commit and its failure is logged, not
returned. Custom procedures do not run server policies, because their body is
already the trusted server code; call the policy yourself there when needed.

```http
POST /db/p/<procedure>
```

## Client

```ts
import { createClient } from "@lightstart/backend/client";

const client = createClient({ base: "/db" });
const rows = await client.view("public_rsvp").openNow({ eventId: "e1" });
const close = client.view("public_rsvp").live({ eventId: "e1" }, (data) => console.log(data));

client.setToken(token);
const mine = await client.model("rsvp").add({ eventId: "e1", name: "Me" });
await client.model("rsvp").query({ where: { eventId: "e1" }, order: "-name", limit: 20 });
await client.model("rsvp").edit(mine.id, { state: "maybe" });
```

The client sends the token `setToken` gives it as a Bearer header. It signs
nobody in: that is `@lightstart/auth`'s `auth` controller. `live` opens
`/db/live` and returns its close function. `model` is the shape of a generated
view plus its `add`, `edit` and `remove` procedures.

## In an app: the `server` adapter

The `server` adapter type is declared in `package.json` (`light.adapters`), so
a store naming `adapter: "server"` gets it from the generation. A model in that
store reads its generated view and writes its generated procedures, the server
running the permissions, hooks and validation again (the page's store runs
them first, so a hook must be safe to run twice). An id the page's store made
is kept, so it must be new.

```ts
import { configureBackend } from "@lightstart/backend/page";

configureBackend({ token: () => auth.token(), url: "https://api.example" });
```

`url` points at another origin; by default the app's own origin. `token`
answers the bearer token (auth plugs in here), and `fetch` / `WebSocket` let a
test replace the transport.

A model a query read is followed over one `/db/live` socket, which names the
session through the `light.session` subprotocol; when the server re-sends the
model's view after a commit, the adapter emits light's `modelChanged` with
`action: "sync"`, and every component bound to the model fetches again.

## Sessions

Sign-in is `@lightstart/auth`, served at `/api/auth/*` over the backend's own
file (the same endpoints `@lightstart/api`'s server answers). The auth tables
(`users`, `auth_codes`, `oauth_accounts`, `auth_handoffs`,
`auth_code_requests`) live beside the app's models; only the auth routes touch
them. The session is auth's HS256 JWT, read as a Bearer token on a request and
as the `light.session` subprotocol on a live socket. `callerFromRequest` reads
the user row again on every request, so a deleted account or a revoked admin
takes effect at once.

The backend uses the environment's `JWT_SECRET`; when there is none it makes
one once and keeps it in `_backend_meta`, so a local backend opens with no
setup. A deploy sets `JWT_SECRET`.

## In a light project

Add a `src/backend.ts` (or `.js`) beside the app's models:

```ts
import T from "@lightstart/light/types";
import { defineProcedure, defineView } from "@lightstart/backend/server";

export default {
  models: {
    rsvp: {
      eventId: T.string({ required: true }),
      name: T.string({ required: true }),
      userId: T.string(),
      $permissions: { read: "owner", create: "owner", write: "owner", ownerField: "userId" },
    },
  },
  views: [defineView({ name: "public_rsvp", sql: "SELECT id, name FROM rsvp", auth: "public" })],
  procedures: [defineProcedure({ name: "rsvp.set_state", run: (tx, input) => tx.models.rsvp.edit(input.id, { state: input.state }) })],
};
```

`light serve` then mounts it at `/db` and `/api/auth`, with the file
`.data/backend.db` (or the config's `dbPath`, or `LIGHT_BACKEND_SQLITE_PATH`).
Without `src/backend` the route claims nothing, so the package stays inert. The
config's keys are `createBackend`'s (`models`, `views`, `procedures`,
`policies`, `mailer`, ...), plus `dbPath` and `seed(backend)`, run once when the
backend opens.

`projectBackend(projectDir)` (`@lightstart/backend/project`) answers that same
backend, opened once per project, so a project's own server routes read
through the instance `/db` writes through:

```ts
import { App, html } from "@lightstart/server";
import { projectBackend } from "@lightstart/backend/project";

export default ({ projectDir }) =>
  new App().get("/", async () => {
    const backend = await projectBackend(projectDir);
    return html(render(JSON.parse(backend.runView("event"))));
  });
```

## Several cores

A backend on a file can be opened by several worker threads at once, each with
its own writable connection: SQLite lets one write at a time (WAL,
`busy_timeout`) and readers never wait. What a thread cannot keep to itself
lives in the file or crosses as a message:

- **ETag stamps** are a table, `_backend_stamps` (a counter per model and a
  version row), bumped inside the write's transaction, with the epoch in
  `_backend_meta`, so every thread computes the same ETag and a commit and its
  stamp change are one. A connection caches the counters and reloads them when
  `PRAGMA data_version` says another connection committed.
- **Live updates:** the thread that committed notifies its own live hub and
  posts `{ type: "committed", models }` on a `BroadcastChannel` named after the
  file; every other thread re-runs its own subscriptions for those models.
- **Startup:** the schema, the secret and the project's seed run once, in the
  primary, before the workers open the file (`projectBackend(dir, { seed: false })`).

A native server runs the same backend over `@lightstart/sqlite/native`; the
core imports no driver, so a binary passes the native database to
`createBackend`.

## Limits

- One process owns the writer; procedures group-commit per tick by default.
- An identity unlink and a provider-agnostic account merge are auth's own
  limits.
- Litestream can tail the WAL with no code here; run one writer process.

## Test

```bash
light test @lightstart/backend
```
