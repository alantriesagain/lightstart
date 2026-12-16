# @lightstart/harness

The harness kit: what a terminal app needs to let a user work with agents on one kind of work
(coding, a job search, an assistant over the others). An app on it is a harness or several:
lightcode holds the coding, jobs and assistant harnesses, and its plan is `PLAN-harness-kit.md` in
its repository.

| Folder | What it is |
|---|---|
| `agent/` | the MCP server an app serves its own tools with (127.0.0.1, a token per agent), one-shot completions, the session titles and summaries, the status-line data an agent reports |
| `conversation/` | the conversation with an agent, agent-neutral: the model, the events, the agent role, requests, the journal of a session and what it writes to the records, the transcript, the lines a view draws |
| `light-agent/` | light agent, an agent of the app's own (`lightAgentMain`): model clients, the loop, ACP over stdio, sessions on disk, the extension host and its tools; the app gives it its prompt, tools and context files per harness in the ACP session's `_meta` |
| `screen/` | what plugins put on the screen: columns, tab columns declared by a harness or a plugin, tabs, band strips, status segments, menu entries, and `ScreenController` holding them |
| `chat/` | the chat views: the transcript with the composer, the request panel, the completion strip, the Tools tab, and `ChatHost`, the abstract class the app subclasses |
| `identity.ts`, `current.ts` | the app's identity (its name, store and project folders, MCP server, plugins' global), and the start in progress its controllers fill |
| `harnesses/` | `Harness`, a kind of work: the built-in plugins it loads, its layout, its words, light agent's prompt and tools in it |
| `host/`, `controllers/`, `views/` | the app's host, its controllers' classes and the screen's frame (the shell, tab columns, column widths, the chat and tools widgets); an app keeps a file per controller and view in its own folders, over these |
| `runtime/`, `api/` | the plugins' runtime (QuickJS through @lightstart/plugins) and the core of their API, a file per namespace; an app adds its own namespaces |
| `services/`, `hub/`, `http/` | the store, the records, the trust, the project folder, scope, devices, workers and VMs; the hub every app's sessions register with |
| `modes/` | the runs of an app's binary that are not its interface (`--hub`, `--light-agent`, `--relay`, `--records`, `--attach`, `--vm`, `--prepare`, `--node-info`), each a function an app's mode file calls |
| `plugins/`, `harness.d.ts` | the built-in plugins every harness loads, calling the global `harness` and typed by `harness.d.ts`; an app builds them beside its own |

The layers import only those before them, in that order (agent, conversation, light-agent, screen,
chat, then the app's layer: the rest), and nothing of an app. Where a layer needs something of the app, it holds an abstract class
the app subclasses: `ChatHost` for the chat, `SessionStore` for the session records, `CommitSource`
for the commits a turn made.

Each part is imported by its path, `@lightstart/harness/conversation/conversation.ts`; `index.ts`
names the classes an app starts from.

Tests: `test/harness.test.ts`, run from the repository root with `light test --all -- harness/test/harness.test.ts`.
The layers' own tests are lightcode's for now (its `test/`), where they drive the app headless.
