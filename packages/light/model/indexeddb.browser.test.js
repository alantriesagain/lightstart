import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import T from "../types/index.js";
import { createStore } from "./store.ts";
import IndexedDBAdapter from "./indexeddb.ts";

if (typeof indexedDB === "undefined")
  throw new Error("indexedDB is not defined; browser-only suite, run with --browser");

const models = {
  session: {
    dayKey: T.string({ index: true }),
    done: T.boolean({ index: true, defaultValue: false }),
    startedAt: T.datetime(),
    tags: T.array({ index: true, defaultValue: [] }),
    note: T.string({ defaultValue: "" }),
  },
};

const open = (name, extra = {}) => {
  const adapter = Object.assign(Object.create(IndexedDBAdapter), { name, version: 1, models, isDefaultAdapter: true, ...extra });
  return adapter;
};

describe("IndexedDB adapter", () => {
  const name = `idb-test-${Date.now()}`;
  let adapter;
  let store;

  before(async () => {
    await new Promise((resolve) => { const req = indexedDB.deleteDatabase(name); req.onsuccess = req.onerror = () => resolve(undefined); });
    adapter = open(name);
    await adapter.init();
    store = createStore({ models, databases: { indexeddb: adapter }, defaultAdapter: "indexeddb" });
  });

  after(async () => {
    await adapter.close();
    await new Promise((resolve) => { const req = indexedDB.deleteDatabase(name); req.onsuccess = req.onerror = () => resolve(undefined); });
  });

  it("round-trips booleans and dates through their stored encodings", async () => {
    const started = new Date("2026-01-02T03:04:05Z");
    const row = await store.add("session", { dayKey: "2026-01-02", done: true, startedAt: started, tags: ["a", "b"] });
    assert.equal(row.done, true);
    assert.equal(row.startedAt instanceof Date, true);
    const raw = await new Promise((resolve) => {
      const request = adapter.db.transaction("session").objectStore("session").get(row.id);
      request.onsuccess = () => resolve(request.result);
    });
    assert.equal(raw.done, 1);
    assert.equal(raw.startedAt, started.getTime());
    const back = await store.get("session", row.id);
    assert.equal(back.done, true);
    assert.equal(back.startedAt.getTime(), started.getTime());
    assert.equal(back.note, "");
  });

  it("query reads a key range from an index and matches the rest in memory", async () => {
    await store.addMany("session", [
      { dayKey: "2026-01-03", done: false, tags: ["a"] },
      { dayKey: "2026-01-04", done: true, tags: ["c"] },
      { dayKey: "2026-01-05", done: false, tags: [] },
    ]);
    const page = await store.query("session", { where: { dayKey: { ">=": "2026-01-03", "<=": "2026-01-04" }, done: false }, order: "-dayKey", limit: 5 });
    assert.deepEqual(page.rows.map((r) => r.dayKey), ["2026-01-03"]);
    assert.equal(page.total, 1);
    const tagged = await store.getAll("session", { where: { tags: { has: "a" } } });
    assert.equal(tagged.length, 2);
    assert.equal(await store.count("session", { where: { done: true } }), 2);
    assert.equal(await store.count("session"), 4);
    assert.equal(await store.exists("session", { dayKey: "2026-01-05" }), true);
  });

  it("update replaces the row, delete removes it, insertMany writes one transaction", async () => {
    const [row] = await store.getAll("session", { where: { dayKey: "2026-01-05" } });
    const edited = await store.edit("session", row.id, { note: "edited", done: true });
    assert.equal(edited.note, "edited");
    assert.equal((await store.get("session", row.id)).done, true);
    await store.remove("session", row.id);
    assert.equal(await store.get("session", row.id), null);
    const rows = await adapter.insertMany("session", [{ id: "bulk-1", dayKey: "x" }, { id: "bulk-2", dayKey: "y" }]);
    assert.deepEqual(rows.map((r) => r.id), ["bulk-1", "bulk-2"]);
    assert.equal(await adapter.count("session", { dayKey: "x" }), 1);
  });

  it("reopening with a new model adds its store one version up", async () => {
    await adapter.close();
    const grown = open(name, { models: { ...models, note: { body: T.string() } } });
    const db = await grown.init();
    assert.equal(db.objectStoreNames.contains("note"), true);
    assert.equal(db.version, 2);
    await grown.close();
    adapter = open(name, { version: "auto" });
    await adapter.init();
  });

  it("a model whose $shadow names this adapter gets a store and its indexes here, beside the models that live here", async () => {
    await adapter.close();
    const shadowed = open(name, { version: "auto", models: { ...models, draft: { $store: "file", $shadow: "indexeddb", title: T.string({ index: true }) } } });
    const db = await shadowed.init();
    assert.equal(db.objectStoreNames.contains("draft"), true);
    assert.equal(db.transaction("draft").objectStore("draft").indexNames.contains("title"), true);
    await shadowed.insert("draft", { id: "d1", title: "a", pending: { id: "s1" } });
    await shadowed.insert("draft", { id: "d2", title: "b" });
    const { rows, total } = await shadowed.query("draft", { where: { title: "a" } });
    assert.deepEqual([rows, total], [[{ id: "d1", title: "a", pending: { id: "s1" } }], 1], "a row keeps keys the schema does not name");
    await shadowed.close();
    adapter = open(name, { version: "auto" });
    await adapter.init();
  });

  it("an app store's database holds the models whose $store names it, main those that name none", async () => {
    const appModels = { note: { title: T.string() }, task: { $store: "device", title: T.string({ index: true }) } };
    const names = [`${name}-main`, `${name}-device`];
    const main = open(names[0], { models: appModels, appStore: "main" });
    const device = open(names[1], { models: appModels, appStore: "device", isDefaultAdapter: false });
    const [mainDb, deviceDb] = [await main.init(), await device.init()];
    assert.deepEqual([...mainDb.objectStoreNames], ["note"]);
    assert.deepEqual([...deviceDb.objectStoreNames], ["task"]);
    await device.insert("task", { id: "t1", title: "a" });
    assert.deepEqual((await device.query("task", { where: { title: "a" } })).rows, [{ id: "t1", title: "a" }]);
    await main.close();
    await device.close();
    for (const each of names) await new Promise((resolve) => { const req = indexedDB.deleteDatabase(each); req.onsuccess = req.onerror = () => resolve(undefined); });
  });
});

describe("a limited, ordered read", () => {
  const name = `idb-ordered-${Date.now()}`;
  const fields = { chat: T.string({ index: true }), at: T.number(), pinned: T.boolean({ defaultValue: false }), kind: T.string({ defaultValue: "a" }) };
  const plain = { line: fields };
  const indexed = { line: { ...fields, $indexes: [{ fields: ["chat", "at"] }, { fields: ["pinned", "at"] }] } };
  const drop = () => new Promise((resolve) => { const req = indexedDB.deleteDatabase(name); req.onsuccess = req.onerror = () => resolve(undefined); });
  const rows = Array.from({ length: 900 }, (_, i) => ({ id: `r${(i * 7919) % 900}`, chat: `c${i % 3}`, at: Math.floor(i / 7), pinned: i % 10 === 0, kind: i % 4 === 0 ? "b" : "a" }));
  let adapter;

  before(async () => {
    await drop();
    const old = open(name, { models: plain });
    await old.insertMany("line", rows);
    await old.close();
    adapter = open(name, { models: indexed });
    await adapter.init();
  });
  after(async () => {
    await adapter.close();
    await drop();
  });

  const reads = async (run) => {
    const { openCursor, getAll } = { openCursor: IDBIndex.prototype.openCursor, getAll: IDBIndex.prototype.getAll };
    const seen = { walked: 0, whole: 0 };
    IDBIndex.prototype.openCursor = function (...args) { seen.walked += 1; return openCursor.apply(this, args); };
    IDBIndex.prototype.getAll = function (...args) { seen.whole += 1; return getAll.apply(this, args); };
    try {
      return [await run(), seen];
    } finally {
      Object.assign(IDBIndex.prototype, { openCursor, getAll });
    }
  };

  it("adds an index a model gained to the store that already held its rows", () => {
    assert.deepEqual([...adapter.db.transaction("line").objectStore("line").indexNames], ["chat", "chat+at", "pinned+at"]);
  });

  it("answers what reading everything answers, ties, offsets and totals included", async () => {
    const asked = [
      { where: { chat: "c1" }, order: "-at", limit: 20 },
      { where: { chat: "c1" }, order: "at", limit: 20, offset: 13 },
      { where: { chat: "c1" }, order: "-at", limit: 5, offset: 298 },
      { where: { chat: { "=": "c2" } }, order: "-at", limit: 9, fields: ["at"] },
      { where: { chat: "none" }, order: "-at", limit: 9 },
      { where: { pinned: true }, order: "-at", limit: 11 },
      { order: "-pinned,-at", limit: 30 },
      { where: { chat: "c0", kind: "b" }, order: "-at", limit: 12, total: false },
      { where: { chat: "c0", at: { "<": 60 } }, order: "-at", limit: 12, total: false },
    ];
    for (const options of asked) {
      const [page, seen] = await reads(() => adapter.query("line", options));
      const whole = await adapter.query("line", { ...options, limit: undefined, offset: undefined });
      const from = options.offset ?? 0;
      assert.deepEqual(page.rows, whole.rows.slice(from, from + options.limit), JSON.stringify(options));
      if (options.total !== false) assert.equal(page.total, whole.total, JSON.stringify(options));
      assert.deepEqual(seen, { walked: 1, whole: 0 }, `${JSON.stringify(options)} walks its index`);
    }
  });

  it("reads everything when the index cannot answer: mixed directions, a total with another condition, a row it lacks", async () => {
    const mixed = await adapter.query("line", { order: "-pinned,at", limit: 3 });
    assert.deepEqual(mixed.rows.map((row) => [row.pinned, row.at]), [[true, 0], [true, 1], [true, 2]]);
    const both = await adapter.query("line", { where: { chat: "c0", kind: "b" }, order: "-at", limit: 5 });
    assert.equal(both.total, rows.filter((row) => row.chat === "c0" && row.kind === "b").length);
    await adapter.insert("line", { id: "timeless", chat: "lone" });
    const lone = await adapter.query("line", { where: { chat: "lone" }, order: "-at", limit: 5 });
    assert.deepEqual([lone.rows.map((row) => row.id), lone.total], [["timeless"], 1]);
    await adapter.delete("line", "timeless");
  });
});

describe("the indexeddb adapter, a model that gained fields", () => {
  const name = `light-gained-${Date.now()}`;
  const older = { note: { title: T.string({ defaultValue: "" }), at: T.number({ defaultValue: 0 }) } };
  const newer = { note: { ...older.note, draft: T.string({ defaultValue: "" }), tags: T.array({ defaultValue: [] }), seen: T.boolean({ defaultValue: false }), size: T.number() } };

  it("answers the rows written before with the new fields' defaults, and does not write them", async () => {
    const before = open(name, { models: older });
    await before.insertMany("note", [{ id: "a", title: "one", at: 1 }, { id: "b", title: "two", at: 2 }]);
    await before.close();
    const after = open(name, { models: newer });
    const whole = { title: "one", at: 1, draft: "", tags: [], seen: false };
    assert.deepEqual(await after.get("note", "a"), { id: "a", ...whole });
    const page = await after.query("note", { where: { draft: "", seen: false }, order: "at" });
    assert.deepEqual(page.rows.map((row) => row.id), ["a", "b"]);
    assert.notEqual(page.rows[0].tags, page.rows[1].tags, "each row has an array of its own");
    assert.equal("size" in page.rows[0], false, "a field with no default stays absent");
    const raw = await new Promise((resolve) => {
      const asked = after.db.transaction("note").objectStore("note").get("a");
      asked.onsuccess = () => resolve(asked.result);
    });
    assert.deepEqual(Object.keys(raw).sort(), ["at", "id", "title"]);
    await after.close();
    indexedDB.deleteDatabase(name);
  });
});
