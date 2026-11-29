// node-only
/// <reference lib="dom" />
/**
 * @file The backend over an in-memory SQLite file: generated and declared
 * views, owner scoping, ETags, procedures, permissions, same-origin and
 * security defaults, the client, `$serverPolicy`, group commit, live
 * subscriptions, and the project mount.
 */

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import T from "@lightstart/light/types";
import { bodyOf, connect, request } from "@lightstart/server/memory";
import { done, eq, eqn, ok } from "@lightstart/test/assert.ts";

import { defineProcedure, defineView } from "../server/index.ts";
import { createNodeBackend } from "../server/node.ts";
import { createClient } from "../page/client.ts";

import type { App } from "@lightstart/server";
import type { Backend, Mailer, Row } from "../index.ts";

interface Answer {
  status: number;
  body: string;
  headers: { get(name: string): string | null };
}

interface CallOptions {
  token?: string | null;
  body?: unknown;
  headers?: Record<string, string>;
  protocol?: string | undefined;
}

const call = async (app: App, method: string, path: string, options: CallOptions = {}): Promise<Answer> => {
  const init: { headers: Record<string, string>; body?: string; protocol?: string } = { headers: { ...(options.headers ?? {}) } };
  if (options.protocol !== undefined) init.protocol = options.protocol;
  if (options.body !== undefined) {
    init.body = JSON.stringify(options.body);
    init.headers["content-type"] = "application/json";
  }
  if (options.token !== undefined && options.token !== null) init.headers["authorization"] = `Bearer ${options.token}`;
  const reply = await request(app, method, path, init);
  return { status: reply.status, body: await bodyOf(reply), headers: reply.headers };
};

const codeOf = (message: string): string => {
  const match = /\b(\d{6})\b/.exec(message);
  if (match === null) throw new Error(`no code in "${message}"`);
  return match[1] as string;
};

const models = () => ({
  event: {
    title: T.string({ required: true }),
    city: T.string(),
    $permissions: { read: "public", create: "none", write: "none", delete: "none" },
  },
  rsvp: {
    eventId: T.string({ required: true, index: true }),
    name: T.string({ required: true }),
    state: T.string({ defaultValue: "yes" }),
    note: T.string(),
    userId: T.string({ index: true }),
    $permissions: { read: "owner", create: "owner", write: "owner", delete: "owner", ownerField: "userId" },
  },
});

interface Open {
  backend: Backend;
  login: (email: string) => Promise<{ token: string; user: Row }>;
  sent: string[];
}

const open = async (policies: Record<string, Record<string, (context: Record<string, unknown>) => unknown>> = {}): Promise<Open> => {
  const sent: string[] = [];
  const mailer: Mailer = {
    send(message) {
      sent.push(message.text);
    },
  };
  const backend = await createNodeBackend({
    dbPath: ":memory:",
    models: models(),
    policies,
    mailer,
    views: [
      defineView({
        name: "public_rsvp",
        sql: "SELECT id, eventId, name, state FROM rsvp WHERE (:eventId IS NULL OR eventId = :eventId) AND state != 'hidden'",
        params: { eventId: T.string() },
        auth: "public",
      }),
    ],
    procedures: [
      defineProcedure({
        name: "rsvp.set_state",
        input: { id: T.string({ required: true }), state: T.string({ required: true }) },
        auth: "user",
        writes: ["rsvp"],
        run: (tx, input) => tx.models["rsvp"]!.edit(input["id"] as string, { state: input["state"] }),
      }),
    ],
  });
  backend.db.prepare("INSERT INTO event (id, title, city) VALUES (?, ?, ?)").run(["e1", "Meetup", "Rio"]);
  const login = async (email: string): Promise<{ token: string; user: Row }> => {
    sent.length = 0;
    const asked = await call(backend.app, "POST", "/api/auth/otp", { body: { email } });
    eqn(`a code is mailed to ${email}`, asked.status, 200);
    const message = sent[sent.length - 1] ?? "";
    const verified = await call(backend.app, "POST", "/api/auth/verify", { body: { email, code: codeOf(message) } });
    eqn(`the code signs ${email} in`, verified.status, 200);
    return JSON.parse(verified.body) as { token: string; user: Row };
  };
  return { backend, login, sent };
};

const rows = async (app: App, name: string, params: Record<string, string> = {}, token: string | null = null): Promise<{ status: number; rows: Row[] | null; body: string; headers: { get(name: string): string | null } }> => {
  const query = new URLSearchParams(params).toString();
  const answer = await call(app, "GET", `/db/v/${name}${query === "" ? "" : `?${query}`}`, { token });
  return { status: answer.status, rows: answer.status === 200 ? (JSON.parse(answer.body) as Row[]) : null, body: answer.body, headers: answer.headers };
};

const procedure = async (app: App, name: string, input: unknown, token: string | null = null): Promise<{ status: number; result: Row | null; body: string }> => {
  const answer = await call(app, "POST", `/db/p/${name}`, { token, body: input });
  return { status: answer.status, result: answer.body === "" ? null : (JSON.parse(answer.body) as Row), body: answer.body };
};

const main = async (): Promise<void> => {
  {
    const { backend } = await open();
    try {
      const events = await rows(backend.app, "event");
      eqn("a public model view answers", events.status, 200);
      eq("with its row", events.rows?.[0]?.["title"] as string, "Meetup");
      const publicRsvp = await rows(backend.app, "public_rsvp", { eventId: "e1" });
      eqn("a parameterized public view answers", publicRsvp.status, 200);
      eq("with no rows yet", JSON.stringify(publicRsvp.rows), "[]");
      const first = await rows(backend.app, "event");
      const etag = first.headers.get("etag");
      const second = await call(backend.app, "GET", "/db/v/event", { headers: { "if-none-match": etag ?? "" } });
      eqn("an unchanged view answers 304", second.status, 304);
      eq("with the same etag", second.headers.get("etag") ?? "", etag ?? "");
      eq("and no body", second.body, "");
    } finally {
      await backend.close();
    }
  }

  {
    const { backend, login } = await open();
    try {
      const one = await login("one@example.com");
      const two = await login("two@example.com");
      eqn("an owner adds a row", (await procedure(backend.app, "rsvp.add", { eventId: "e1", name: "One" }, one.token)).status, 200);
      eqn("the owner reads it", (await rows(backend.app, "rsvp", {}, one.token)).rows?.length ?? -1, 1);
      eqn("another user does not", (await rows(backend.app, "rsvp", {}, two.token)).rows?.length ?? -1, 0);
      eqn("an anonymous reader is refused", (await rows(backend.app, "rsvp")).status, 401);

      const added = await procedure(backend.app, "rsvp.add", { eventId: "e1", name: "One", state: "maybe" }, one.token);
      eq("the server stamps the owner", added.result?.["userId"] as string, one.user["id"] as string);
      const id = added.result?.["id"] as string;
      eqn("another user's edit is refused", (await procedure(backend.app, "rsvp.edit", { id, patch: { note: "mine" } }, two.token)).status, 403);
      const edited = await procedure(backend.app, "rsvp.edit", { id, patch: { note: "mine" } }, one.token);
      eq("the owner's edit is kept", edited.result?.["note"] as string, "mine");
      eqn("an anonymous write is refused", (await procedure(backend.app, "rsvp.add", { eventId: "e1", name: "Anonymous" })).status, 401);

      const changed = await procedure(backend.app, "rsvp.set_state", { id, state: "no" }, one.token);
      eq("a declared procedure runs", changed.result?.["state"] as string, "no");
      eqn("its input is validated", (await procedure(backend.app, "rsvp.set_state", { id }, one.token)).status, 400);

      const visible = await rows(backend.app, "public_rsvp", { eventId: "e1" });
      ok("a public projection shows the visible row", (visible.rows?.length ?? 0) >= 1);
      ok("and hides a private column", visible.rows !== null && !("note" in (visible.rows[0] ?? {})));
      await procedure(backend.app, "rsvp.set_state", { id, state: "hidden" }, one.token);
      const afterHide = (await rows(backend.app, "public_rsvp", { eventId: "e1" })).rows ?? [];
      ok("a hidden row leaves the public view", afterHide.every((row) => row["id"] !== id));
    } finally {
      await backend.close();
    }
  }

  {
    const seen: unknown[] = [];
    const sent: string[] = [];
    const schema = models();
    (schema.rsvp as Record<string, unknown>)["$hooks"] = {
      afterAdd(row: Row) {
        seen.push(row["id"]);
        return row;
      },
    };
    const backend = await createNodeBackend({ dbPath: ":memory:", models: schema, mailer: { send: (message) => void sent.push(message.text) } });
    try {
      const asked = await call(backend.app, "POST", "/api/auth/otp", { body: { email: "hook@example.com" } });
      eqn("sign-in works beside a hook", asked.status, 200);
      const verified = await call(backend.app, "POST", "/api/auth/verify", { body: { email: "hook@example.com", code: codeOf(sent[0] ?? "") } });
      const token = (JSON.parse(verified.body) as { token: string }).token;
      const added = await procedure(backend.app, "rsvp.add", { eventId: "e1", name: "One" }, token);
      eq("an after-commit hook saw the id", JSON.stringify(seen), JSON.stringify([added.result?.["id"]]));
    } finally {
      await backend.close();
    }
  }

  {
    const { backend } = await open();
    try {
      const refused = await call(backend.app, "POST", "/db/p/rsvp.add", { headers: { host: "app.example", origin: "https://app.example", "sec-fetch-site": "same-site" }, body: { eventId: "e1", name: "One" } });
      eqn("a same-site browser write is refused", refused.status, 403);
      eq("with the same-origin message", JSON.parse(refused.body)["error"] as string, "cross-origin request refused");
      const accepted = await call(backend.app, "POST", "/db/p/rsvp.add", { headers: { host: "app.example", origin: "https://app.example", "sec-fetch-site": "same-origin" }, body: { eventId: "e1", name: "One" } });
      eqn("a same-origin write passes to the procedure", accepted.status, 401);
      eqn("a cross-origin read is allowed", (await call(backend.app, "GET", "/db/v/event", { headers: { host: "app.example", origin: "https://evil.example" } })).status, 200);
      const health = await call(backend.app, "GET", "/db/health");
      eq("a reply carries nosniff", health.headers.get("x-content-type-options") ?? "", "nosniff");
      eq("and SAMEORIGIN", health.headers.get("x-frame-options") ?? "", "SAMEORIGIN");
    } finally {
      await backend.close();
    }
  }

  {
    const backend = await createNodeBackend({ dbPath: ":memory:", models: { bare: { title: T.string() } }, mailer: { send: () => undefined } });
    try {
      eqn("a model with no permissions has no view", (await rows(backend.app, "bare")).status, 404);
      eqn("and no writes", (await procedure(backend.app, "bare.add", { title: "x" })).status, 404);
    } finally {
      await backend.close();
    }
    const hidden = await createNodeBackend({ dbPath: ":memory:", models: { note: { title: T.string(), secret: T.string({ protected: true }), $permissions: { read: "public" } } }, mailer: { send: () => undefined } });
    try {
      const insert = hidden.db.prepare("INSERT INTO note (id, title, secret) VALUES (?, ?, ?)");
      for (let index = 0; index < 150; index++) insert.run([`n${String(index)}`, `Title ${String(index)}`, "hidden"]);
      const visible = await rows(hidden.app, "note");
      eqn("a non-admin read is capped", visible.rows?.length ?? -1, 100);
      ok("a protected column is never returned", visible.rows !== null && !("secret" in (visible.rows[0] ?? {})));
      eqn("and cannot be filtered on", (await rows(hidden.app, "note", { _where: JSON.stringify({ secret: "hidden" }) })).status, 400);
    } finally {
      await hidden.close();
    }
  }

  {
    const { backend, login } = await open();
    try {
      const one = await login("stamp@example.com");
      const two = await login("move@example.com");
      const created = await procedure(backend.app, "rsvp.add", { eventId: "e1", name: "One", userId: two.user["id"] }, one.token);
      eq("the owner is stamped on create", created.result?.["userId"] as string, one.user["id"] as string);
      const edited = await procedure(backend.app, "rsvp.edit", { id: created.result?.["id"], patch: { userId: two.user["id"], note: "mine" } }, one.token);
      eq("an owner cannot move on edit", edited.result?.["userId"] as string, one.user["id"] as string);

      const boss = await login("boss@example.com");
      backend.db.prepare("UPDATE users SET admin = 1 WHERE id = ?").run([boss.user["id"] as string]);
      eqn("the admin reads every owner's row", (await rows(backend.app, "rsvp", {}, boss.token)).rows?.length ?? -1, 1);
    } finally {
      await backend.close();
    }
  }

  {
    const { backend, login } = await open();
    try {
      const fetchVia = async (url: string, init: RequestInit = {}): Promise<Response> => {
        const parsed = new URL(url, "http://localhost");
        const reply = await request(backend.app, init.method ?? "GET", parsed.pathname + parsed.search, { headers: (init.headers ?? {}) as Record<string, string>, body: init.body as string | undefined });
        return new Response(await bodyOf(reply), { status: reply.status, headers: { "content-type": "application/json" } });
      };
      const client = createClient({ fetch: fetchVia });
      eqn("the client reads a view", (await client.view("event").openNow() as unknown[]).length, 1);
      const session = await login("client@example.com");
      client.setToken(session.token);
      const added = await client.model("rsvp").add({ eventId: "e1", name: "Client" }) as Row;
      eq("the client writes through a procedure", added["userId"] as string, session.user["id"] as string);
      const page = await client.model("rsvp").query({ where: { eventId: "e1" }, order: "-name", limit: 10 });
      eqn("its query answers a total", page.total, 1);
      eq("and its rows", page.rows[0]?.["name"] as string, "Client");
      eqn("its count", await client.model("rsvp").count({ eventId: "e1" }), 1);
      eq("its get", (await client.model("rsvp").get(added["id"] as string))?.id as string, added["id"] as string);
      eq("its edit", ((await client.model("rsvp").edit(added["id"] as string, { state: "maybe" })) as Row)["state"] as string, "maybe");
      eq("its declared procedure", ((await client.procedure("rsvp.set_state").run({ id: added["id"], state: "no" })) as Row)["state"] as string, "no");
      eq("its remove", String(await client.model("rsvp").remove(added["id"] as string)), "true");
    } finally {
      await backend.close();
    }
  }

  {
    const seen: unknown[] = [];
    const gate = {
      beforeCreate(context: Record<string, unknown>) {
        const data = context["data"] as Row;
        if (data["title"] === "no") return false;
        return { title: String(data["title"]).toUpperCase() };
      },
      afterCreate(context: Record<string, unknown>) {
        seen.push((context["record"] as Row)["id"]);
      },
      beforeUpdate() {
        return { note: "from policy" };
      },
    };
    const backend = await createNodeBackend({
      dbPath: ":memory:",
      models: {
        note: {
          title: T.string({ required: true }),
          note: T.string(),
          $permissions: { read: "public", create: "public", write: "public", delete: "public" },
          $serverPolicy: "gate",
        },
      },
      policies: { gate },
      mailer: { send: () => undefined },
    });
    try {
      const added = await call(backend.app, "POST", "/db/p/note.add", { body: { title: "yes" } });
      eqn("a server policy allows", added.status, 200);
      eq("and merges its before value", (JSON.parse(added.body) as Row)["title"] as string, "YES");
      eqn("and runs its after phase", seen.length, 1);
      eqn("a server policy can refuse", (await call(backend.app, "POST", "/db/p/note.add", { body: { title: "no" } })).status, 403);
      const edited = await call(backend.app, "POST", "/db/p/note.edit", { body: { id: (JSON.parse(added.body) as Row)["id"], patch: {} } });
      eq("and merges its update value", (JSON.parse(edited.body) as Row)["note"] as string, "from policy");
    } finally {
      await backend.close();
    }
    try {
      await createNodeBackend({ dbPath: ":memory:", models: { note: { title: T.string(), $serverPolicy: "missing" } }, mailer: { send: () => undefined } });
      ok("a missing policy is refused", false);
    } catch (error) {
      ok("a missing policy is refused", error instanceof Error && error.message.includes("not in the policies option"));
    }
  }

  {
    const backend = await createNodeBackend({
      dbPath: ":memory:",
      models: { note: { title: T.string(), $permissions: { read: "public", create: "public" }, $hooks: { afterAdd() { throw new Error("boom"); } } } },
      mailer: { send: () => undefined },
    });
    try {
      eqn("a throwing after-hook does not fail the write", (await call(backend.app, "POST", "/db/p/note.add", { body: { title: "kept" } })).status, 200);
      eqn("the row is kept", (await rows(backend.app, "note")).rows?.length ?? -1, 1);
    } finally {
      await backend.close();
    }
    const returning = await createNodeBackend({
      dbPath: ":memory:",
      models: { note: { title: T.string(), $permissions: { read: "public", create: "public" } } },
      policies: {},
      mailer: { send: () => undefined },
      procedures: [
        defineProcedure({
          name: "note.insert",
          auth: "public",
          writes: ["note"],
          run: (tx, input) => tx.sql`INSERT INTO note (id, title) VALUES (${input["id"]}, ${input["title"]}) RETURNING *`,
        }),
      ],
    });
    try {
      const answer = await call(returning.app, "POST", "/db/p/note.insert", { body: { id: "n1", title: "One" } });
      eqn("tx.sql answers INSERT ... RETURNING", answer.status, 200);
      eq("with the row", (JSON.parse(answer.body) as Row[])[0]?.["title"] as string, "One");
    } finally {
      await returning.close();
    }
  }

  {
    const seen: unknown[] = [];
    const backend = await createNodeBackend({
      dbPath: ":memory:",
      models: {
        note: {
          title: T.string({ required: true, unique: true }),
          $permissions: { read: "public", create: "public" },
          $hooks: { afterAdd(row: Row) { seen.push(row["id"]); return row; } },
        },
      },
      mailer: { send: () => undefined },
    });
    try {
      const [one, two] = await Promise.all([
        call(backend.app, "POST", "/db/p/note.add", { body: { title: "same" } }),
        call(backend.app, "POST", "/db/p/note.add", { body: { title: "same" } }),
      ]);
      eq("one grouped write wins and one conflicts", JSON.stringify([one.status, two.status].sort()), JSON.stringify([200, 409]));
      eqn("only the winning row is stored", (await rows(backend.app, "note")).rows?.length ?? -1, 1);
      eqn("and only its after-hook ran", seen.length, 1);
    } finally {
      await backend.close();
    }
  }

  {
    const { backend, login } = await open();
    try {
      const one = await login("live@example.com");
      const client = await connect(backend.app, "/db/live", { headers: { authorization: `Bearer ${one.token}` } });
      eqn("the live socket opens", Number(client.open), 1);
      client.send(JSON.stringify({ type: "subscribe", view: "rsvp", params: {} }));
      await waitFor(() => client.received.length >= 1);
      eqn("it hears the current view", (JSON.parse(client.received[0] ?? "{}") as { data?: unknown[] }).data?.length ?? -1, 0);
      await procedure(backend.app, "rsvp.add", { eventId: "e1", name: "One" }, one.token);
      eqn("the re-run waits for the write's reply", client.received.length, 1);
      await new Promise((resolve) => setTimeout(resolve, 10));
      eqn("then it hears the changed view", (JSON.parse(client.received[1] ?? "{}") as { data?: unknown[] }).data?.length ?? -1, 1);
      client.close();
      await backend.close();
    } catch (error) {
      await backend.close();
      throw error;
    }
  }

  {
    const { backend, login } = await open();
    try {
      const two = await login("revoked@example.com");
      const client = await connect(backend.app, "/db/live", { headers: { authorization: `Bearer ${two.token}` } });
      client.send(JSON.stringify({ type: "subscribe", view: "rsvp", params: {} }));
      backend.db.prepare("DELETE FROM users WHERE id = ?").run([two.user["id"] as string]);
      await backend.live?.notifyChanged(new Set(["rsvp"]));
      eqn("a revoked session's socket closes at the next re-run", Number(await waitFor(() => !client.open)), 1);
      eqn("with 4001", client.code, 4001);
      client.close();
      await backend.close();
    } catch (error) {
      await backend.close();
      throw error;
    }
  }

  {
    const project = mkdtempSync(join(tmpdir(), "light-backend-"));
    try {
      mkdirSync(join(project, "src"));
      writeFileSync(join(project, "src", "backend.ts"), `export default { models: { note: { title: { $type: "string", required: true }, $permissions: { read: "public", create: "public", write: "public", delete: "public" } } } };\n`);
      const { projectBackend } = await import("../server/project.ts");
      const backend = await projectBackend(project);
      ok("a project with src/backend opens", backend !== null);
      if (backend !== null) {
        eqn("it answers an empty view", (await rows(backend.app, "note")).status, 200);
        const added = await call(backend.app, "POST", "/db/p/note.add", { body: { title: "one" } });
        eqn("and a write", added.status, 200);
        await backend.close();
      }
    } finally {
      rmSync(project, { recursive: true, force: true });
    }
  }

  done();
};

const waitFor = async (check: () => boolean, timeout = 2000): Promise<boolean> => {
  const start = Date.now();
  while (!check()) {
    if (Date.now() - start > timeout) return false;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  return true;
};

await main();
