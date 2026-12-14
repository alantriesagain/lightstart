import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import T from "@lightstart/light/types";
import { registerTools, webmcpAvailable } from "../index.js";

/**
 * @typedef {object} Call
 * @property {Record<string, unknown>} tool
 * @property {{ signal?: AbortSignal }} options
 */

/**
 * @typedef {object} FakeApi
 * @property {{ registerTool: (tool: Record<string, unknown>, options?: { signal?: AbortSignal }) => void, getTools: () => Record<string, unknown>[] }} api
 * @property {Call[]} calls
 * @property {string[]} aborted
 */

/** @type {("document" | "window")[]} */
const patched = [];

/**
 * @param {string} key
 * @param {unknown} value
 */
const setGlobal = (key, value) => {
  /** @type {Record<string, unknown>} */ (/** @type {unknown} */ (globalThis))[key] = value;
  patched.push(/** @type {"document" | "window"} */ (key));
};

afterEach(() => {
  const root = /** @type {Record<string, unknown>} */ (/** @type {unknown} */ (globalThis));
  for (const key of patched.splice(0)) delete root[key];
});

/** @returns {FakeApi} */
const fakeModelContext = () => {
  /** @type {Call[]} */
  const calls = [];
  /** @type {string[]} */
  const aborted = [];
  const api = {
    /** @param {Record<string, unknown>} tool @param {{ signal?: AbortSignal }} [options] */
    registerTool(tool, options = {}) {
      calls.push({ tool, options });
      options.signal?.addEventListener("abort", () => aborted.push(String(tool.name)));
    },
    getTools() {
      return calls.map((call) => call.tool);
    },
  };
  return { api, calls, aborted };
};

/** @returns {FakeApi} */
const fakeToolManager = () => {
  /** @type {Call[]} */
  const calls = [];
  /** @type {string[]} */
  const aborted = [];
  const api = {
    /** @param {Record<string, unknown>} tool @param {{ signal?: AbortSignal }} [options] */
    registerTool(tool, options = {}) {
      calls.push({ tool, options });
      options.signal?.addEventListener("abort", () => aborted.push(String(tool.name)));
    },
    getTools() {
      return calls.map((call) => call.tool);
    },
  };
  return { api, calls, aborted };
};

describe("webmcp: availability", () => {
  it("answers false with neither API and true with either", () => {
    assert.equal(webmcpAvailable(), false);
    const context = fakeModelContext();
    setGlobal("document", { modelContext: context.api });
    assert.equal(webmcpAvailable(), true);
  });

  it("does nothing when WebMCP is absent", () => {
    const unregister = registerTools([
      { name: "add", description: "Add one", input: { text: T.string() }, execute: () => "ok" },
    ]);
    assert.equal(typeof unregister, "function");
    assert.doesNotThrow(() => unregister());
  });
});

describe("webmcp: document.modelContext (v1)", () => {
  it("registers the shape the API expects, with the schema from T", () => {
    const context = fakeModelContext();
    setGlobal("document", { modelContext: context.api });

    const unregister = registerTools([
      {
        name: "add_task",
        title: "Add a task",
        description: "Add a task to the person's list",
        input: { text: T.string({ required: true }) },
        output: { id: T.string({ required: true }) },
        annotations: { readOnly: false, consequential: true, untrustedContent: true },
        execute: () => ({ id: "1" }),
      },
    ]);

    const call = context.calls[0];
    assert.ok(call);
    const tool = call.tool;
    assert.equal(tool.name, "add_task");
    assert.equal(tool.title, "Add a task");
    assert.equal(tool.description, "Add a task to the person's list");
    assert.deepEqual(tool.inputSchema, {
      type: "object",
      properties: { text: { type: "string" } },
      required: ["text"],
      additionalProperties: false,
    });
    assert.deepEqual(tool.outputSchema, {
      type: "object",
      properties: { id: { type: "string" } },
      required: ["id"],
      additionalProperties: false,
    });
    assert.deepEqual(tool.annotations, {
      readOnlyHint: false,
      consequentialHint: true,
      untrustedContentHint: true,
    });
    assert.equal(typeof tool.execute, "function");
    unregister();
  });

  it("refuses a wrong input without running execute", async () => {
    const context = fakeModelContext();
    setGlobal("document", { modelContext: context.api });
    let ran = false;
    registerTools([
      {
        name: "add_task",
        description: "Add a task",
        input: { text: T.string({ required: true }) },
        execute: () => {
          ran = true;
          return "added";
        },
      },
    ]);
    const execute = /** @type {(input: unknown) => Promise<unknown>} */ (context.calls[0]?.tool.execute);
    await assert.rejects(() => execute({ text: 5 }), /invalid input/);
    await assert.rejects(() => execute({}), /invalid input/);
    assert.equal(ran, false);
  });

  it("passes a right input to execute unchanged", async () => {
    const context = fakeModelContext();
    setGlobal("document", { modelContext: context.api });
    /** @type {unknown[]} */
    const seen = [];
    registerTools([
      {
        name: "add_task",
        description: "Add a task",
        input: { text: T.string({ required: true }) },
        execute: (input) => {
          seen.push(input);
          return { added: true };
        },
      },
    ]);
    const execute = /** @type {(input: unknown) => Promise<unknown>} */ (context.calls[0]?.tool.execute);
    const input = { text: "Buy milk" };
    assert.deepEqual(await execute(input), { added: true });
    assert.equal(seen[0], input);
  });

  it("unregisters by aborting one controller per registration", () => {
    const context = fakeModelContext();
    setGlobal("document", { modelContext: context.api });
    const unregister = registerTools([
      { name: "one", description: "One", input: {}, execute: () => 1 },
      { name: "two", description: "Two", input: {}, execute: () => 2 },
    ]);
    assert.equal(context.calls.length, 2);
    assert.notEqual(context.calls[0]?.options.signal, context.calls[1]?.options.signal);
    assert.equal(context.calls[0]?.options.signal?.aborted, false);
    unregister();
    assert.deepEqual(context.aborted, ["one", "two"]);
  });

  it("unregisters when the caller's signal aborts", () => {
    const context = fakeModelContext();
    setGlobal("document", { modelContext: context.api });
    const controller = new AbortController();
    registerTools([{ name: "one", description: "One", input: {}, execute: () => 1 }], {
      signal: controller.signal,
    });
    controller.abort();
    assert.deepEqual(context.aborted, ["one"]);
  });
});

describe("webmcp: window.toolManager (v2)", () => {
  it("registers the description and schema under naturalLanguageProperties", () => {
    const context = fakeModelContext();
    const manager = fakeToolManager();
    setGlobal("document", { modelContext: context.api });
    setGlobal("window", { toolManager: manager.api });

    registerTools([
      {
        name: "add_task",
        title: "Add a task",
        description: "Add a task",
        input: { text: T.string({ required: true }) },
        annotations: { readOnly: true },
        execute: () => ({ id: "1" }),
      },
    ]);

    assert.equal(context.calls.length, 0, "the v2 API wins when both exist");
    const tool = manager.calls[0]?.tool;
    assert.ok(tool);
    assert.equal(tool.name, "add_task");
    assert.equal(tool.description, undefined);
    assert.deepEqual(tool.naturalLanguageProperties, {
      title: "Add a task",
      description: "Add a task",
      inputSchema: {
        type: "object",
        properties: { text: { type: "string" } },
        required: ["text"],
        additionalProperties: false,
      },
      outputSchema: {},
      annotations: { readOnlyHint: true },
    });
  });
});

describe("webmcp: refusals at registration", () => {
  /** @param {string} name */
  const toolWithName = (name) => ({ name, description: "A tool", input: {}, execute: () => 1 });

  it("refuses a bad name, naming the tool", () => {
    const context = fakeModelContext();
    setGlobal("document", { modelContext: context.api });
    for (const name of ["", "has space", "sla/sh", "é", "a".repeat(129)])
      assert.throws(() => registerTools([toolWithName(name)]), /tool name/);
    assert.equal(context.calls.length, 0);
  });

  it("refuses a schema it cannot check, naming the tool", () => {
    const context = fakeModelContext();
    setGlobal("document", { modelContext: context.api });
    assert.throws(
      () => registerTools([{ name: "when", description: "A date", input: T.date(), execute: () => 1 }]),
      /"when"/,
    );
    assert.throws(
      () => registerTools([{ name: "ref", description: "A ref", input: { $ref: "#/x" }, execute: () => 1 }]),
      /"ref"/,
    );
    assert.equal(context.calls.length, 0);
  });

  it("checks a JSON Schema input and passes it through", async () => {
    const context = fakeModelContext();
    setGlobal("document", { modelContext: context.api });
    const schema = {
      type: "object",
      properties: { n: { type: "number", minimum: 1 } },
      required: ["n"],
      additionalProperties: false,
    };
    registerTools([
      { name: "count", description: "Count", input: schema, execute: (input) => input },
    ]);
    const tool = context.calls[0]?.tool;
    assert.deepEqual(tool.inputSchema, schema);
    const execute = /** @type {(input: unknown) => Promise<unknown>} */ (tool.execute);
    assert.deepEqual(await execute({ n: 2 }), { n: 2 });
    await assert.rejects(() => execute({ n: 0 }), /invalid input/);
    await assert.rejects(() => execute({ n: "2" }), /invalid input/);
  });
});
