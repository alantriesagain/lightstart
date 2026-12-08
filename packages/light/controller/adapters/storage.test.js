import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { defineController, registerAdapter } from "../index.ts";
import { createStorageAdapter } from "./storage.ts";

const fakeStorage = (backing = new Map()) => ({
  getItem: (k) => (backing.has(k) ? backing.get(k) : null),
  setItem: (k, v) => backing.set(k, String(v)),
  removeItem: (k) => backing.delete(k),
});

const throwingStorage = () => {
  const storage = {};
  for (const method of ["getItem", "setItem", "removeItem"])
    Object.defineProperty(storage, method, { value: () => { throw new Error("denied"); } });
  return storage;
};

let resumeModule = 0;
const freshResumeModule = () => import(`./storage.ts?resume=${++resumeModule}`);

const enumerableStorage = () => {
  const values = new Map();
  const storage = {};
  Object.defineProperties(storage, {
    getItem: { value: (key) => (values.has(key) ? values.get(key) : null) },
    setItem: {
      value: (key, value) => {
        const text = String(value);
        values.set(key, text);
        Object.defineProperty(storage, key, { value: text, enumerable: true, configurable: true, writable: true });
      },
    },
    removeItem: {
      value: (key) => {
        values.delete(key);
        delete storage[key];
      },
    },
  });
  return storage;
};

const useLocalStorage = (storage) => {
  const previous = globalThis.window;
  globalThis.window = { localStorage: storage, sessionStorage: storage };
  return () => {
    if (previous === undefined) delete globalThis.window;
    else globalThis.window = previous;
  };
};

describe("controller/adapters/storage resume adapter", () => {
  it("a prop bound to resume survives a fresh controller instance under the same namespace", async () => {
    const storage = enumerableStorage();
    const restore = useLocalStorage(storage);
    try {
      const resume = await freshResumeModule();
      resume.setResumeKey("window-1");
      registerAdapter("resume", resume.resumeStorage);

      const first = defineController({ name: "resume-draft-first", props: { draft: "" }, sync: { draft: "resume" } });
      first.draft = "half-written";
      assert.equal(storage.getItem("resume:window-1:draft"), "half-written", "the key carries the namespace");
      first.dispose();

      const second = defineController({ name: "resume-draft-second", props: { draft: "" }, sync: { draft: "resume" } });
      assert.equal(second.draft, "half-written", "a fresh controller reads what the removed one left");
      second.dispose();
    } finally {
      restore();
    }
  });

  it("two namespaces do not see each other", async () => {
    const storage = enumerableStorage();
    const restore = useLocalStorage(storage);
    try {
      const one = await freshResumeModule();
      const two = await freshResumeModule();
      one.setResumeKey("one");
      two.setResumeKey("two");

      one.resumeStorage.set("draft", "first");
      two.resumeStorage.set("draft", "second");

      assert.equal(one.resumeStorage.get("draft"), "first");
      assert.equal(two.resumeStorage.get("draft"), "second");
      assert.equal(storage.getItem("resume:one:draft"), "first");
      assert.equal(storage.getItem("resume:two:draft"), "second");
    } finally {
      restore();
    }
  });

  it("clearResume and pruneResume remove only resume keys of the namespaces they name", async () => {
    const storage = enumerableStorage();
    const restore = useLocalStorage(storage);
    try {
      const resume = await freshResumeModule();
      storage.setItem("resume:one:draft", "a");
      storage.setItem("resume:one:scroll", "1");
      storage.setItem("resume:two:draft", "b");
      storage.setItem("resume::draft", "bare");
      storage.setItem("unrelated", "keep");

      resume.clearResume("one");
      assert.equal(storage.getItem("resume:one:draft"), null);
      assert.equal(storage.getItem("resume:one:scroll"), null);
      assert.equal(storage.getItem("resume:two:draft"), "b");
      assert.equal(storage.getItem("resume::draft"), "bare");
      assert.equal(storage.getItem("unrelated"), "keep");

      storage.setItem("resume:one:draft", "a");
      storage.setItem("resume:three:draft", "c");
      resume.pruneResume(["two", ""]);
      assert.equal(storage.getItem("resume:one:draft"), null);
      assert.equal(storage.getItem("resume:three:draft"), null);
      assert.equal(storage.getItem("resume:two:draft"), "b");
      assert.equal(storage.getItem("resume::draft"), "bare");
      assert.equal(storage.getItem("unrelated"), "keep");
    } finally {
      restore();
    }
  });

  it("the default namespace is empty", async () => {
    const storage = enumerableStorage();
    const restore = useLocalStorage(storage);
    try {
      const resume = await freshResumeModule();
      resume.resumeStorage.set("draft", { open: true });
      assert.equal(storage.getItem("resume::draft"), '{"open":true}');
      assert.deepEqual(resume.resumeStorage.get("draft"), { open: true });
    } finally {
      restore();
    }
  });

  it("setResumeKey throws after the first read", async () => {
    const storage = enumerableStorage();
    const restore = useLocalStorage(storage);
    try {
      const resume = await freshResumeModule();
      resume.setResumeKey("window-1");
      resume.resumeStorage.get("draft");
      assert.throws(() => resume.setResumeKey("window-2"), /already been read/);
    } finally {
      restore();
    }
  });

  it("setResumeKey refuses a namespace holding the separator", async () => {
    const storage = enumerableStorage();
    const restore = useLocalStorage(storage);
    try {
      const resume = await freshResumeModule();
      assert.throws(() => resume.setResumeKey("a:b"), /may not contain/);
    } finally {
      restore();
    }
  });
});

describe("controller/adapters/storage createStorageAdapter", () => {
  it("round-trips objects and arrays through JSON", () => {
    const adapter = createStorageAdapter(/** @type {any} */ (fakeStorage()), "t");
    adapter.set("obj", { a: 1 });
    adapter.set("arr", [1, 2]);
    adapter.set("str", "plain");
    assert.deepEqual(adapter.get("obj"), { a: 1 });
    assert.deepEqual(adapter.get("arr"), [1, 2]);
    assert.equal(adapter.get("str"), "plain");
    assert.equal(adapter.has("obj"), true);
    adapter.remove("obj");
    assert.equal(adapter.get("obj"), null);
  });

  it("reads a stored string as JSON only when it is JSON, and as written otherwise", () => {
    const backing = new Map([["plain", "hello"], ["story", "true story"], ["spaced", "  [1, 2]"], ["number", "42"], ["broken", "{oops"], ["quoted", '"a"'], ["empty", ""]]);
    const adapter = createStorageAdapter(/** @type {any} */ (fakeStorage(backing)), "t");
    assert.equal(adapter.get("plain"), "hello");
    assert.equal(adapter.get("story"), "true story");
    assert.deepEqual(adapter.get("spaced"), [1, 2]);
    assert.equal(adapter.get("number"), 42);
    assert.equal(adapter.get("broken"), "{oops");
    assert.equal(adapter.get("quoted"), "a");
    assert.equal(adapter.get("empty"), "");
  });

  it("get answers the defaultValue for absent keys", () => {
    const adapter = createStorageAdapter(/** @type {any} */ (fakeStorage()), "t");
    assert.equal(adapter.get("missing"), null);
    assert.deepEqual(adapter.get("missing", []), []);
    assert.equal(adapter.get("missing", "anon"), "anon");
  });

  it("a throwing Storage never throws through the adapter", () => {
    const adapter = createStorageAdapter(/** @type {any} */ (throwingStorage()), "t");
    assert.deepEqual(adapter.get("k", "fallback"), "fallback");
    assert.deepEqual(adapter.set("k", 1), { key: "k" });
    assert.deepEqual(adapter.remove("k"), { key: "k" });
    assert.equal(adapter.has("k"), false);
    assert.deepEqual(adapter.keys(), []);
    assert.deepEqual(adapter.entries(), []);
  });

  it("set still notifies key listeners on success", () => {
    const adapter = createStorageAdapter(/** @type {any} */ (fakeStorage()), "t");
    const seen = [];
    adapter.on("k", (v) => seen.push(v));
    adapter.set("k", 7);
    assert.deepEqual(seen, [7]);
  });
});
