# @lightstart/webmcp

One adapter over [WebMCP](https://webmachinelearning.github.io/webmcp/), the draft web API through
which a page registers tools an agent can call. A Light app declares each tool's input as `T`
fields, and the adapter turns them into JSON Schema, registers the tool on whichever API the page
has, and checks every call's input before `execute` runs. The page never touches
`document.modelContext` or `window.toolManager` itself, so the coming move between them is one
change in this package.

```js
import { registerTools, webmcpAvailable } from "@lightstart/webmcp";
import T from "@lightstart/light/types";

webmcpAvailable(); // whether this page can register tools

const unregister = registerTools([
  {
    name: "add_task",
    title: "Add a task",
    description: "Add a task to the person's list",
    input: { text: T.string({ required: true }), due: T.string() },
    output: { id: T.string({ required: true }) },
    annotations: { readOnly: false, consequential: false, untrustedContent: false },
    async execute({ text }) {
      return { id: await addTask(text) };
    },
  },
  {
    name: "list_tasks",
    description: "List the person's open tasks",
    input: {},
    annotations: { readOnly: true },
    execute: () => tasks(),
  },
]);

unregister(); // aborts every registration
```

## `registerTools(tools, { signal } = {})`

Registers each tool and answers a function that unregisters all of them. Each tool is:

| Field | What it is |
|---|---|
| `name` | 1 to 128 characters of `A-Z a-z 0-9 _ - .`; checked at registration |
| `title` | An optional person-facing name |
| `description` | The model-facing description |
| `input` | A `T` fields record (`{ text: T.string({ required: true }) }`), a `T` descriptor, or a JSON Schema object |
| `output` | The same forms for the value `execute` answers; optional |
| `annotations` | `{ readOnly, consequential, untrustedContent }`, mapped to WebMCP's `readOnlyHint`, `consequentialHint`, `untrustedContentHint` |
| `execute(input, { signal })` | Runs the tool; its answer is returned to the agent |

The input is converted with `toJsonSchema` from `@lightstart/light/types/json-schema`; a JSON Schema
object is first read by `fromJsonSchema` to be sure it is checkable. Something JSON Schema cannot
say (a hand-written `customValidator`, a relationship, a date) makes registration throw, naming the
tool, rather than register a schema that checks less than the tool means.

Unregistering goes through one `AbortController` per registration, because WebMCP has no
`unregisterTool`. The optional `signal` aborts every registration when it aborts.

## The input check

Chromium does not check an input against `inputSchema` — and any agent may call a tool — so the
adapter runs `checkJson` over the converted schema before `execute`. A wrong input throws an error
the agent reads, and `execute` does not run. A right input reaches `execute` unchanged (the same
object it was given). No value is coerced.

## Without WebMCP

Where neither API is present, `webmcpAvailable()` is `false`, `registerTools` does nothing, and the
returned unregister is a no-op. An app calls it unconditionally and runs the same in every browser.

## The move to `window.toolManager`

The current API is `document.modelContext.registerTool(tool, { signal })`, with `title`,
`description`, `inputSchema`, `outputSchema` and `annotations` on the tool. The redesign puts those
model-facing fields under `naturalLanguageProperties` on `window.toolManager.registerTool(tool,
{ signal })`; when `window.toolManager` exists the adapter registers there instead, with the
description, schema and hints under `naturalLanguageProperties`. That v2 path is written from the
standard's explainer (`generalized-tool-calling.md`) and is **untested**: no Chromium here ships the
`WebMCPv2` flag, so only the `document.modelContext` path is exercised by the tests.

## Tests

`test/webmcp.test.ts` is the node test (marked `// node-only`: the module imports
`@lightstart/light/types/json-schema`, whose `.js` entry scriptc compiles as an npm package), a
plain script on `@lightstart/test/assert.ts`. Run it from the package with `light test`, or from
light's root with:

```bash
node packages/cli/bin/light.js test --all -- webmcp/test/webmcp.test.ts
```

`test/webmcp.browser.test.js` is the Chromium test; it is skipped unless the browser exposes
`document.modelContext` (Chromium launched with `--enable-features=WebMCP`). The source is
`index.ts`.
