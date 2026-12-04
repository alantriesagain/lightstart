/**
 * @file `@lightstart/app/serve` outside a browser: a process keeps the stores
 * (JSONL files through `JsonlAdapterType`) and serves them over a port it
 * makes itself, as a desktop backend does for its page. The other end is a
 * bare rpc client: it opens the stores, writes and reads a model, calls a
 * project handler, hears a relayed event and follows a mirrored signal. A
 * store the process opened itself and wrote to first is served as it is, and
 * a page's open and close leave it open.
 */

import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import T from "@lightstart/light/types";
import { defineModel } from "@lightstart/light/model";
import type { ModelSchema } from "@lightstart/light/model";
import { event, signal } from "@lightstart/light/signals";
import { client, mirror, relay } from "@lightstart/rpc";
import type { Port } from "@lightstart/rpc";
import { done, eq, ok } from "@lightstart/test/assert.ts";
import { defineApp } from "../index.ts";
import { JsonlAdapterType } from "../jsonl.ts";
import { defineWorker, openServedStore, serveModels } from "../serve.ts";

const schema: ModelSchema = {
  title: T.string({ required: true }),
  done: T.boolean({ defaultValue: false }),
};
const task = defineModel("task", schema);

type Listener = (message: { data: unknown }) => void;

/** One end of an in-memory channel: what one side posts, the other hears on the next turn. */
class End {
  heard: Listener[] = [];
  other: End | null = null;

  postMessage(data: unknown): void {
    const copy: unknown = JSON.parse(JSON.stringify(data));
    const to = this.other;
    if (to === null) return;
    void Promise.resolve().then(() => {
      for (const listener of to.heard) listener({ data: copy });
    });
  }

  addEventListener(name: string, listener: Listener): void {
    if (name === "message") this.heard.push(listener);
  }

  removeEventListener(name: string, listener: Listener): void {
    if (name === "message") this.heard = this.heard.filter((entry) => entry !== listener);
  }
}

const pair = (): End[] => {
  const a = new End();
  const b = new End();
  a.other = b;
  b.other = a;
  return [a, b];
};

const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

const main = async (): Promise<void> => {
  const dir = mkdtempSync(join(tmpdir(), "light-app-serve-"));
  const ends = pair();
  const backend = ends[0] as unknown as Port;
  const page = ends[1] as unknown as Port;
  const level = signal<unknown>(80);
  const reminder = event<unknown>();
  const served = serveModels({
    app: defineApp({ name: "served", host: "tui", stores: { main: {} } }),
    models: { task },
    port: backend,
    adapters: [new JsonlAdapterType(dir)],
    worker: defineWorker({
      serve: { twice: (value: unknown) => Number(value) * 2 },
      relay: { reminder },
      mirror: { level: { signal: level, owner: true } },
    }),
  });
  try {
    const rpc = client(page, { timeoutMs: 5000 });
    const heard: string[] = [];
    const reminders = event<unknown>();
    reminders.on((value) => heard.push(String(value)));
    relay(page, { reminder: reminders });
    const levelHere = signal<unknown>(0);
    mirror(page, "level", levelHere, { owner: false });

    await rpc.request("open", {});
    const added = (await rpc.request("model", { action: "MODEL:ADD", model: "task", payload: { row: { title: "Book the flat" } } })) as Record<string, unknown>;
    eq("a model write answers the stored row", String(added["title"]), "Book the flat");
    const page1 = (await rpc.request("model", { action: "MODEL:QUERY", model: "task", payload: { opts: {} } })) as Record<string, unknown>;
    eq("a query reads it back", String(page1["total"]), "1");
    ok("the row is on disk, in the jsonl file of its model", existsSync(join(dir, "task.jsonl")) && readFileSync(join(dir, "task.jsonl"), "utf8").includes("Book the flat"));
    eq("a project handler answers beside light's", String(await rpc.request("twice", 21)), "42");

    reminder.emit("water the plants");
    level.value = 79;
    await wait(20);
    eq("a relayed event reaches the other side", heard.join(","), "water the plants");
    eq("a mirrored signal follows its owner", String(levelHere.value), "79");
    await rpc.request("store.close", {});
    rpc.close();
  } finally {
    served.dispose();
    rmSync(dir, { recursive: true, force: true });
  }

  const keptDir = mkdtempSync(join(tmpdir(), "light-app-serve-kept-"));
  const keptEnds = pair();
  const keptBackend = keptEnds[0] as unknown as Port;
  const keptPage = keptEnds[1] as unknown as Port;
  const app = defineApp({ name: "kept", host: "tui", stores: { main: {} } });
  const store = await openServedStore({ app, models: { task }, adapters: [new JsonlAdapterType(keptDir)] });
  await task.add({ title: "Written by the backend" });
  let openedTimes = 0;
  const kept = serveModels({
    app,
    models: { task },
    port: keptBackend,
    store,
    worker: defineWorker({ opened: () => { openedTimes += 1; } }),
  });
  try {
    const rpc = client(keptPage, { timeoutMs: 5000 });
    await rpc.request("open", {});
    await rpc.request("open", {});
    const rows = (await rpc.request("model", { action: "MODEL:QUERY", model: "task", payload: { opts: {} } })) as Record<string, unknown>;
    eq("a store the process opened is served with what it wrote", String(rows["total"]), "1");
    eq("the project's opened runs once, however often a page opens", String(openedTimes), "1");
    await rpc.request("store.close", {});
    const after = (await rpc.request("model", { action: "MODEL:QUERY", model: "task", payload: { opts: {} } })) as Record<string, unknown>;
    eq("a page's close leaves the kept store open", String(after["total"]), "1");
    rpc.close();
  } finally {
    kept.dispose();
    await store.close();
    rmSync(keptDir, { recursive: true, force: true });
  }
  done();
};

await main();
