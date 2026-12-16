// node-only
/**
 * @file The WebMCP adapter's cases: availability, the document.modelContext (v1)
 * path, window.toolManager (v2), and refusals at registration.
 */

import { done, eq, eqn, ok, throws } from "@lightstart/test/assert.ts";
import T from "@lightstart/light/types";
import { registerTools, webmcpAvailable } from "../index.ts";

interface Call {
  tool: Record<string, unknown>;
  options: { signal?: AbortSignal };
}

interface FakeToolApi {
  registerTool(tool: Record<string, unknown>, options?: { signal?: AbortSignal }): void;
  getTools(): Record<string, unknown>[];
}

interface FakeApi {
  api: FakeToolApi;
  calls: Call[];
  aborted: string[];
}

const patched: ("document" | "window")[] = [];

const setGlobal = (key: "document" | "window", value: unknown): void => {
  const root = globalThis as unknown as Record<string, unknown>;
  root[key] = value;
  patched.push(key);
};

const resetGlobals = (): void => {
  const root = globalThis as unknown as Record<string, unknown>;
  for (const key of patched.splice(0)) delete root[key];
};

const isObject = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const same = (a: unknown, b: unknown): boolean => {
  if (a === b) return true;
  if (Array.isArray(a) && Array.isArray(b))
    return a.length === b.length && a.every((value, index) => same(value, b[index]));
  if (isObject(a) && isObject(b)) {
    const keysA = Object.keys(a);
    const keysB = Object.keys(b);
    return keysA.length === keysB.length && keysA.every((key) => Object.prototype.hasOwnProperty.call(b, key) && same(a[key], b[key]));
  }
  return false;
};

const deepEq = (name: string, actual: unknown, expected: unknown): void => {
  ok(name, same(actual, expected));
};

const rejects = async (name: string, fn: () => Promise<unknown>, contains: string): Promise<void> => {
  let threw = false;
  let message = "";
  try {
    await fn();
  } catch (caught) {
    threw = true;
    message = caught instanceof Error ? caught.message : String(caught);
  }
  ok(name, threw && message.includes(contains));
};

const asExecute = (value: unknown): ((input: unknown) => Promise<unknown>) =>
  value as unknown as (input: unknown) => Promise<unknown>;

const fakeModelContext = (): FakeApi => {
  const calls: Call[] = [];
  const aborted: string[] = [];
  const api: FakeToolApi = {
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

const fakeToolManager = (): FakeApi => {
  const calls: Call[] = [];
  const aborted: string[] = [];
  const api: FakeToolApi = {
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

const main = async (): Promise<void> => {
  // availability
  {
    eq("availability: false with neither API", String(webmcpAvailable()), "false");
    const context = fakeModelContext();
    setGlobal("document", { modelContext: context.api });
    eq("availability: true with document.modelContext", String(webmcpAvailable()), "true");
    resetGlobals();
  }

  {
    const unregister = registerTools([{ name: "add", description: "Add one", input: { text: T.string() }, execute: () => "ok" }]);
    eq("absent: answers an unregister function", typeof unregister, "function");
    let threw = false;
    try {
      unregister();
    } catch {
      threw = true;
    }
    ok("absent: unregister is a no-op", !threw);
    resetGlobals();
  }

  // document.modelContext (v1)
  {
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
    ok("v1: a tool is registered", call !== undefined);
    if (call === undefined) {
      resetGlobals();
      return;
    }
    const tool = call.tool;
    eq("v1: name", String(tool.name), "add_task");
    eq("v1: title", String(tool.title), "Add a task");
    eq("v1: description", String(tool.description), "Add a task to the person's list");
    deepEq("v1: inputSchema from T", tool.inputSchema, {
      type: "object",
      properties: { text: { type: "string" } },
      required: ["text"],
      additionalProperties: false,
    });
    deepEq("v1: outputSchema from T", tool.outputSchema, {
      type: "object",
      properties: { id: { type: "string" } },
      required: ["id"],
      additionalProperties: false,
    });
    deepEq("v1: annotations are hints", tool.annotations, {
      readOnlyHint: false,
      consequentialHint: true,
      untrustedContentHint: true,
    });
    eq("v1: execute is a function", typeof tool.execute, "function");
    unregister();
    resetGlobals();
  }

  {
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
    const execute = asExecute(context.calls[0]?.tool.execute);
    await rejects("v1: a wrong-typed input is refused", () => execute({ text: 5 }), "invalid input");
    await rejects("v1: a missing required input is refused", () => execute({}), "invalid input");
    eq("v1: execute did not run on a wrong input", String(ran), "false");
    resetGlobals();
  }

  {
    const context = fakeModelContext();
    setGlobal("document", { modelContext: context.api });
    const seen: unknown[] = [];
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
    const execute = asExecute(context.calls[0]?.tool.execute);
    const input = { text: "Buy milk" };
    deepEq("v1: a right input answers what execute returns", await execute(input), { added: true });
    ok("v1: execute sees the same input object", seen[0] === input);
    resetGlobals();
  }

  {
    const context = fakeModelContext();
    setGlobal("document", { modelContext: context.api });
    const unregister = registerTools([
      { name: "one", description: "One", input: {}, execute: () => 1 },
      { name: "two", description: "Two", input: {}, execute: () => 2 },
    ]);
    eqn("v1: two tools are registered", context.calls.length, 2);
    ok("v1: each registration has its own signal", context.calls[0]?.options.signal !== context.calls[1]?.options.signal);
    eq("v1: the registration signal starts unaborted", String(context.calls[0]?.options.signal?.aborted), "false");
    unregister();
    deepEq("v1: unregister aborts each tool's controller", context.aborted, ["one", "two"]);
    resetGlobals();
  }

  {
    const context = fakeModelContext();
    setGlobal("document", { modelContext: context.api });
    const controller = new AbortController();
    registerTools([{ name: "one", description: "One", input: {}, execute: () => 1 }], {
      signal: controller.signal,
    });
    controller.abort();
    deepEq("v1: the caller's signal aborts the registration", context.aborted, ["one"]);
    resetGlobals();
  }

  // window.toolManager (v2)
  {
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

    eqn("v2: the v2 API wins when both exist", context.calls.length, 0);
    const tool = manager.calls[0]?.tool;
    ok("v2: a tool is registered on the manager", tool !== undefined);
    if (tool === undefined) {
      resetGlobals();
      return;
    }
    eq("v2: name", String(tool.name), "add_task");
    ok("v2: description stays off the tool", tool.description === undefined);
    deepEq("v2: description and schema sit under naturalLanguageProperties", tool.naturalLanguageProperties, {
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
    resetGlobals();
  }

  // refusals at registration
  const toolWithName = (name: string): { name: string; description: string; input: Record<string, unknown>; execute: () => number } => ({
    name,
    description: "A tool",
    input: {},
    execute: () => 1,
  });

  {
    const context = fakeModelContext();
    setGlobal("document", { modelContext: context.api });
    const names = ["", "has space", "sla/sh", "é", "a".repeat(129)];
    names.forEach((name, index) => {
      throws("refusals: bad name #" + String(index + 1) + " is refused", () => registerTools([toolWithName(name)]), "tool name");
    });
    eqn("refusals: no bad name is registered", context.calls.length, 0);
    resetGlobals();
  }

  {
    const context = fakeModelContext();
    setGlobal("document", { modelContext: context.api });
    throws(
      "refusals: a date schema is refused, naming the tool",
      () => registerTools([{ name: "when", description: "A date", input: T.date(), execute: () => 1 }]),
      '"when"',
    );
    throws(
      "refusals: a $ref schema is refused, naming the tool",
      () => registerTools([{ name: "ref", description: "A ref", input: { $ref: "#/x" }, execute: () => 1 }]),
      '"ref"',
    );
    eqn("refusals: no unchecked schema is registered", context.calls.length, 0);
    resetGlobals();
  }

  {
    const context = fakeModelContext();
    setGlobal("document", { modelContext: context.api });
    const schema = {
      type: "object",
      properties: { n: { type: "number", minimum: 1 } },
      required: ["n"],
      additionalProperties: false,
    };
    registerTools([{ name: "count", description: "Count", input: schema, execute: (input) => input }]);
    const tool = context.calls[0]?.tool;
    deepEq("refusals: a JSON Schema input is passed through", tool?.inputSchema, schema);
    const execute = asExecute(tool?.execute);
    deepEq("refusals: a valid JSON Schema input reaches execute", await execute({ n: 2 }), { n: 2 });
    await rejects("refusals: a JSON Schema input below minimum is refused", () => execute({ n: 0 }), "invalid input");
    await rejects("refusals: a JSON Schema input of the wrong type is refused", () => execute({ n: "2" }), "invalid input");
    resetGlobals();
  }
};

await main();
done();
