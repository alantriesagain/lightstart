// node-only
/// <reference lib="dom" />
/**
 * @file The `server` store over a live backend: a model's generated view is
 * read, its generated procedures write (the server stamping the owner), and a
 * live re-send of a followed view becomes light's `modelChanged` sync.
 */

import T from "@lightstart/light/types";
import { createStore } from "@lightstart/light/model/store";
import { modelChanged } from "@lightstart/light/model/events";
import { serve } from "@lightstart/server/node";
import { done, eq, eqn, ok } from "@lightstart/test/assert.ts";

import { createNodeBackend } from "../server/node.ts";
import { BackendAdapterType, configureBackend } from "../page/adapter.ts";

import type { App } from "@lightstart/app";
import type { ModelSchema } from "@lightstart/light/model/types.ts";
import type { Backend } from "../index.ts";

const models = (): Record<string, ModelSchema> => ({
  event: {
    title: T.string({ required: true }),
    $permissions: { read: "public", create: "none", write: "none", delete: "none" },
  } as ModelSchema,
  rsvp: {
    eventId: T.string({ required: true }),
    name: T.string({ required: true }),
    state: T.string({ defaultValue: "yes" }),
    userId: T.string(),
    $permissions: { read: "owner", create: "owner", write: "owner", delete: "owner", ownerField: "userId" },
  } as ModelSchema,
});

const waitFor = async (check: () => boolean): Promise<boolean> => {
  for (let index = 0; index < 200; index++) {
    if (check()) return true;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  return false;
};

const codeOf = (text: string): string => {
  const match = /\b(\d{6})\b/.exec(text);
  if (match === null) throw new Error("no code in the mail");
  return match[1] as string;
};

const main = async (): Promise<void> => {
  const events: Array<{ model: string; action: string }> = [];
  const off = modelChanged.on((change) => events.push({ model: change.model, action: change.action }));
  let sent = "";
  const backend: Backend = await createNodeBackend({ dbPath: ":memory:", models: models(), groupCommit: false, mailer: { send: (message) => void (sent = message.text) } });
  backend.db.prepare("INSERT INTO event (id, title) VALUES (?, ?)").run(["e1", "Meetup"]);
  const server = await serve(backend.app, { port: 0, host: "127.0.0.1", sockets: {} });
  const origin = `http://127.0.0.1:${String(server.port)}`;
  let store: ReturnType<typeof createStore> | null = null;
  try {
    const asked = await fetch(`${origin}/api/auth/otp`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: "me@example.com" }) });
    eqn("a code is mailed", asked.status, 200);
    const verified = await fetch(`${origin}/api/auth/verify`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: "me@example.com", code: codeOf(sent) }) });
    const token = (await verified.json() as { token: string }).token;

    configureBackend({ token: () => token });
    const adapter = await new BackendAdapterType().open({ name: "test" } as App, "server", origin, models(), true);
    await adapter.init();
    store = createStore({ models: models(), databases: { server: adapter }, defaultAdapter: "server" });

    const page = await store.query("event", { order: "title" });
    eq("a query reads the generated view", JSON.stringify(page.rows.map((row) => row["title"])), JSON.stringify(["Meetup"]));
    eqn("with its total", page.total, 1);
    eq("get reads the row", (await store.get("event", "e1"))?.["title"] as string, "Meetup");
    eqn("count matches", await store.count("event", {}), 1);

    const added = await store.add("rsvp", { eventId: "e1", name: "Me", userId: "someone-else" });
    ok("a write through the procedures gets an id", typeof added["id"] === "string");
    ok("the server stamps the owner", added["userId"] !== "someone-else");
    eq("a default is applied server-side", added["state"] as string, "yes");
    const edited = await store.edit("rsvp", added["id"] as string, { state: "maybe" });
    eq("an edit is stored", edited["state"] as string, "maybe");
    eq("a filtered read sees it", JSON.stringify((await store.getAll("rsvp", { where: { eventId: "e1" } })).map((row) => row["state"])), JSON.stringify(["maybe"]));
    eq("remove answers true", String(await store.remove("rsvp", added["id"] as string)), "true");
    eqn("and the count is zero", await store.count("rsvp", {}), 0);

    await store.query("rsvp", {});
    await new Promise((resolve) => setTimeout(resolve, 100));
    events.length = 0;
    const other = await fetch(`${origin}/db/p/rsvp.add`, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${token}` }, body: JSON.stringify({ eventId: "e1", name: "From another tab" }) });
    eqn("a write from another tab succeeds", other.status, 200);
    ok("the live re-send becomes a sync change", await waitFor(() => events.some((event) => event.model === "rsvp" && event.action === "sync")));
  } finally {
    await store?.close();
    await server.close();
    await backend.close();
    off();
    done();
  }
};

await main();
