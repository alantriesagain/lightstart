// The plugin API the harness kit gives its JS plugins (the `harness` global, defined by
// @lightstart/plugins' prelude around the app's namespaces). A plugin is a .js file in a plugin
// folder that calls `harness.plugin(...)`; for editor checking, start it with
//   /// <reference path="/path/to/lightcode.d.ts" />
//   // @ts-check
// Values cross into the core as JSON, so what a plugin passes and keeps is plain data.
// lightcode's own namespaces and types are added in lightcode.d.ts.

declare namespace harness {
  /** A key as the core saw it: `spec` is modifiers then the key ("f5", "alt+down", "char:]"). */
  interface Key {
    spec: string;
    name: string;
    text: string;
    ctrl: boolean;
    alt: boolean;
    shift: boolean;
  }

  /**
   * An action: what a key can do, named so a keymap can bind keys to it. Its scope is "" (anywhere),
   * a column ("chat" | "side" | "tools" | "code"), a tab id, or "input" (the composer); `key` is its
   * default key spec, or several. `run` gets the key and a count (1 unless a keymap plugin repeats it)
   * and answers true when it took the key.
   */
  interface ActionDef {
    id: string;
    scope?: string;
    help?: string;
    key?: string | string[];
    run(key: Key, count: number): boolean | void;
  }

  /** A keymap: by scope, a key spec ("ctrl+char:p", "*" for any key) to the action(s) it runs, or null to bind it to nothing. */
  type Keymap = Record<string, Record<string, string | string[] | null>>;

  interface Command {
    /** With its slash: "/hello". */
    name: string;
    /** What follows the name in /help ("<name>"). */
    usage?: string;
    help?: string;
    run(arg: string): void;
    /**
     * The values its argument can take given `arg`, what is typed so far, best first: the strip
     * above the composer lists them as the user types, ↑↓ choose, Enter runs the command with the
     * one chosen, Tab puts it in. A string is its own label.
     */
    complete?(arg: string): (string | { value: string; label?: string; detail?: string })[];
  }

  /** A request that just opened in the request panel: its id, its category ("permission", "question", "plan"), its name, and one line of what it asks. */
  interface RequestOpened {
    id: string;
    category: string;
    name: string;
    summary: string;
  }

  /** The hooks a plugin can listen to; most listeners get nothing and read what changed (requestOpened's gets the request). */
  type Hook = "conversationChanged" | "sessionsChanged" | "filesLoaded" | "statusLoaded" | "folderChanged" | "baseChanged" | "fileShown" | "requestOpened" | "messageSending" | "turnEnded" | "keymapChanged" | "approvalChanged" | "messageChanged" | "chooserChanged" | "clipboardChanged" | "toolsChanged" | "harnessChanged";

  /** A piece of a row in one style; colors are "#rrggbb", "0"…"255" or a name ("gray", "cyan"). */
  interface Run {
    text: string;
    fg?: string;
    bg?: string;
    bold?: boolean;
    dim?: boolean;
    italic?: boolean;
    underline?: boolean;
    /**
     * "spinner": the host draws the spinner's current frame in place of `text` and moves it on its
     * own, so a plugin refreshes for its clocks, not for the spinner; `text` stands in for its width.
     */
    live?: "spinner";
  }

  /** A row: a plain string, or runs on a background. */
  type Row = string | { bg?: string; runs: Run[] };

  /**
   * A node of a panel's tree: its id (unique, kept across refreshes), its label, and its detail,
   * mark and colors. `folder` draws a fold marker and makes the core ask `nodes(id)` when it opens;
   * `open` says it starts open; `enabled` false leaves the cursor off it.
   */
  interface PanelNode {
    id: string;
    label: string;
    detail?: string;
    mark?: string;
    markFg?: string;
    fg?: string;
    bold?: boolean;
    dim?: boolean;
    folder?: boolean;
    open?: boolean;
    enabled?: boolean;
  }

  interface Panel {
    /** Its id: its keys' scope, and what refresh and showPanel name. */
    id: string;
    title?: string;
    /** Left to right among its column's tabs (the files column's built-in ones are 0, 1, 2; the tools column's Tools tab 0). */
    order?: number;
    /** The tab column it shows in: "side" (default), the files column; "tools", the column beside the chat; or one the harness or a plugin (`ui.column`) declared. */
    column?: string;
    /** A row panel's row count (with `rows`). */
    count?(): number;
    /** A row panel's rows `from` to `from + count - 1` at `width` cells (fewer at the end). */
    rows?(from: number, count: number, width: number): Row[];
    /**
     * A tree panel's nodes under `parent` ("" for the roots), called by the core only for open
     * folders and on a refresh, instead of `count`/`rows`. The core owns the cursor, the keys'
     * folding and movement, and draws the tree.
     */
    nodes?(parent: string): PanelNode[];
    /** A tree panel draws branch guides (`├─`, `└─`, `│ `) between a node and its label; false (default) is the plain indent. */
    guides?: boolean;
    /** Enter, or a press away from a folder's marker. */
    activate?(id: string): void;
    /** The core opened or closed a folder (Space, Left or Right, or a press on its marker). */
    toggle?(id: string, open: boolean): void;
    /** The core moved the cursor to `id`. */
    highlight?(id: string): void;
    /** The row under the tabs. */
    info?(): Run[];
    /** Its column's width while it shows, at `cols` terminal columns. */
    width?(cols: number): number;
    /** A row panel's press on row `row` at column `x`. */
    press?(row: number, x: number): void;
    infoPress?(x: number): void;
    shown?(): void;
    /** Another tab of its column took its place. */
    hidden?(): void;
    /** What the tab's link on the band shows after its title (a count, ahead and behind). */
    badge?(): Run[];
  }

  interface Band {
    id: string;
    /** The column it sits under, as wide as it: "chat", "tools", "side" or "code"; "" (default): the last one. */
    under?: string;
    /** The last column the strip reaches, so it spans from `under` through `to` (as wide as those columns together); "" or absent: only `under`. */
    to?: string;
    order?: number;
    lines(width: number): Row[];
    press?(row: number, x: number): void;
  }

  /** Claude Code's status line input, with lightcode's extras under `lightcode`. */
  interface StatusInfo {
    cwd: string;
    session_id: string;
    session_name: string;
    transcript_path: string;
    model: { id: string; display_name: string };
    workspace: { current_dir: string; project_dir: string; added_dirs: string[] };
    version: string;
    output_style: { name: string };
    cost: { total_cost_usd: number; total_duration_ms: number; total_api_duration_ms: number; total_lines_added: number; total_lines_removed: number };
    context_window: {
      total_input_tokens: number;
      total_output_tokens: number;
      context_window_size: number;
      used_percentage: number;
      remaining_percentage: number;
      current_usage: { input_tokens: number; output_tokens: number; cache_creation_input_tokens: number; cache_read_input_tokens: number };
    };
    exceeds_200k_tokens: boolean;
    prompt_cache: { warm: boolean; caching_observed: boolean; ttl: string; expires_at: number; requests: number; misses: number; hit_ratio: number };
    effort: { level: string };
    rate_limits: { five_hour: { used_percentage: number; resets_at: number }; seven_day: { used_percentage: number; resets_at: number } };
    lightcode: { branch: string; mode: string; device: string; activity: string; activity_ms: number; queued: number; reads: number; writes: number; execs: number; agents: number; calls: number; thinking_tokens: number };
  }

  /** What a status segment draws from. */
  interface SegmentContext {
    /** Claude Code's status line input (model, context_window, rate_limits, cost, ...). */
    info: StatusInfo;
    folderName: string;
    /** The latest message alone, "" when there is none. */
    message: string;
    /** The latest message, or the key hints. */
    note: string;
    busy: boolean;
    spinner: string;
    now: number;
  }

  interface Segment {
    /** The name config.json's status lines use. */
    name: string;
    draw(ctx: SegmentContext): Run[];
    press?(): void;
  }

  /** A row of the menu bar a plugin contributes (a label of "-" is a separator). */
  interface MenuContribution {
    /** The menu the row shows under. */
    menu: string;
    label: string;
    /** The action the row runs, as a key would. */
    action?: string;
    order?: number;
  }

  /** A row of a menu a plugin replaces (`ui.menus`): the menu comes from the call, a label of "-" is a separator. */
  interface MenuRow {
    label: string;
    action?: string;
    order?: number;
  }

  /** Drawn things a plugin refreshes when its data changed. */
  interface Drawn {
    refresh(): void;
  }

  /** A process a plugin keeps running (api.process.spawn). */
  interface ProcessHandle {
    /** Whether it started (else `error` heard why). */
    started: boolean;
    /** Write `line` and a newline to its input; false when it has ended. */
    write(line: string): boolean;
    stop(graceMs?: number): void;
    kill(): void;
  }

  /** The status fields an agent fills (Claude Code's status line input, conversation/status-info.ts): context in tokens, rate limits in percent with resets in epoch seconds, times in epoch ms. */
  interface StatusFields {
    sessionId: string;
    transcriptPath: string;
    cwd: string;
    version: string;
    modelId: string;
    knownWindow: number;
    mode: string;
    device: string;
    contextInput: number;
    contextOutput: number;
    contextCacheRead: number;
    contextCacheWrite: number;
    contextSize: number;
    totalInput: number;
    totalOutput: number;
    fiveHourPct: number;
    fiveHourResets: number;
    weekPct: number;
    weekResets: number;
    requests: number;
    misses: number;
    cacheRead: number;
    cacheWrite: number;
    allInput: number;
    cacheTtlMs: number;
    lastRequestMs: number;
    costUsd: number;
    startMs: number;
    apiMs: number;
    linesAdded: number;
    linesRemoved: number;
    thinking: number;
  }

  /** A value the agent lets the user choose (a model, an effort, a mode), and its name on the screen. */
  interface AgentOption {
    value: string;
    name: string;
  }

  /** A session as an agent lists it. */
  /** A session as the records keep it (ASSISTANT.md, Records; @lightstart/harness/conversation/journal-types.ts SessionRecordMeta). `key` is `<agent>-<id>`. */
  interface RecordSession {
    key: string;
    id: string;
    agent: string;
    /** The harness the session ran in (coding, assistant, jobs); "" from a record before this field. */
    harness: string;
    project: string;
    folder: string;
    folders: string[];
    title: string;
    /** "working", "waiting", "idle", "failed", "limited" or "stopped". */
    state: string;
    task: string;
    summary: string;
    startedMs: number;
    updatedMs: number;
    turns: number;
    costUsd: number;
    tokensIn: number;
    tokensOut: number;
    outcome: string;
    reason: string;
    model: string;
    transcript: string;
    /** What its Task subagents in processes of their own cost, beside the turns' own. */
    subagentCostUsd: number;
    subagentTokens: number;
  }

  /** One event of a session's timeline: its time, its kind (journal-types.ts lists them) and its fields. */
  interface RecordEvent {
    at: number;
    kind: string;
    fields: Record<string, unknown>;
  }

  /** Cost and tokens summed from the turns that ended, under one key (a project id, a day YYYY-MM-DD, or a session key). */
  interface RecordCost {
    key: string;
    sessions: number;
    turns: number;
    costUsd: number;
    tokensIn: number;
    tokensOut: number;
    cacheRead: number;
    cacheWrite: number;
    thinking: number;
  }

  /** How turns ended: a count per outcome ("ok", "error", "interrupted", "limit"), and the latest that did not end ok. */
  interface RecordOutcomes {
    counts: { outcome: string; turns: number }[];
    recent: { session: string; at: number; outcome: string; reason: string }[];
  }

  /** A project: its id, name, the folders it was seen at, and its tasks counted by state. */
  interface RecordProject {
    id: string;
    name: string;
    rootCommit: string;
    folders: string[];
    tasks: { state: string; tasks: number }[];
  }

  /** A project's task at its latest revision. `state` is "todo", "doing", "blocked", "review", "done" or "dropped"; `sessions` are session keys. */
  interface RecordTask {
    id: string;
    rev: number;
    project: string;
    title: string;
    state: string;
    sessions: string[];
    by: string;
    note: string;
    /** When it is due (epoch ms; 0 for none), and whether its time of day matters (false: due all that day). */
    due: number;
    hasTime: boolean;
    /** What kind of thing it is ("deadline", "question", "form", "login", ...; "" for none). */
    kind: string;
    /** A URL or a path in the project ("" for none). */
    link: string;
    /** The harness or plugin that made it ("" for none). */
    source: string;
    createdMs: number;
    updatedMs: number;
  }

  /** A lightcode running now, as it registered with the hub. */
  /**
   * A device lightcode can use (DEVICES.md): this machine ("local"), a machine reached over SSH
   * ("ssh": the user's key, a host from ~/.ssh/config, a paired peer, or typed), or an Android phone
   * ("android": adb over USB or Wi-Fi, attached here or to an SSH device named in `via`).
   */
  interface Device {
    id: string;
    name: string;
    kind: "local" | "ssh" | "android";
    /** ssh: user@host[:port]; android: the adb serial (ip:port over Wi-Fi). */
    address: string;
    /** A paired peer's mDNS host name ("" when only its address is known). */
    host: string;
    /** The SSH device an android device is attached to ("" for this machine). */
    via: string;
    /** What the user says it is for ("test phone", "build machine"). */
    role: string;
    online: boolean;
    /** What it reported when last reached: model, OS and version, and for an android its state (device, fastboot, unauthorized). */
    model: string;
    os: string;
    state: string;
    lastSeenMs: number;
    /** It runs without asking (the user's "always allow"). */
    trusted: boolean;
  }

  /** What a device call answered: its exit code and output, or why it did not run (not allowed, offline, unknown device). */
  interface DeviceResult {
    ok: boolean;
    code: number;
    out: string;
    err: string;
    why: string;
  }

  /** A port forward open now (REMOTE.md, "Previews"): a loopback port on the device reached at one here. */
  interface DeviceForward {
    device: string;
    /** The port on the device. */
    remote: number;
    /** The loopback port here. */
    local: number;
    /** When it opened (epoch ms). */
    since: number;
  }

  /** An agent a worker reported from `lightcode --node-info`: its version and whether it is logged in. */
  interface WorkerAgent {
    id: string;
    version: string;
    login: boolean;
  }

  /**
   * A registered `ssh` or `vm` device as a worker (REMOTE.md, "Nodes"): whether its last poll answered
   * (`online`) or it kept an older answer (`stale`), when it last answered, what it offers, and how
   * many sessions its hub serves.
   */
  interface Worker {
    id: string;
    name: string;
    kind: string;
    online: boolean;
    stale: boolean;
    lastSeenMs: number;
    os: string;
    arch: string;
    cpus: number;
    memoryMb: number;
    load: number[];
    agents: WorkerAgent[];
    /** The light agent providers the worker has a key for (or that need none). */
    providers: string[];
    box: boolean;
    hubSessions: number;
  }

  interface LiveSession {
    pid: number;
    folder: string;
    project: string;
    agent: string;
    /** The harness the session runs (coding, assistant, jobs). */
    harness: string;
    session: string;
    /** The registry device the session's agent runs on ("" for this machine). */
    device: string;
    /** `<agent>-<session>`, the target `hub.send` takes. */
    key: string;
    /** It is the user's assistant. */
    assistant: boolean;
    state: string;
    title: string;
  }

  interface AgentSession {
    id: string;
    title?: string;
    firstPrompt?: string;
    /** The last prompt the user sent, the folder it ran in and the model that answered last, when the agent knows them. */
    lastPrompt?: string;
    cwd?: string;
    model?: string;
    mtimeMs?: number;
    size?: number;
  }

  /** What `start` gets: the folder, the model, effort and session to resume chosen, and the command and flags the user set ("" and [] for the agent's own). */
  interface AgentStart {
    cwd: string;
    model: string;
    effort: string;
    resume: string;
    executable: string;
    /** What the agent's system prompt gets appended: the project folder's fixed paragraph, the user's prompt.md and the trusted project's prompt.md ("" for nothing). */
    systemPrompt: string;
    /** Tool permission rules in Claude Code's syntax: the user's, with the trusted project's ask and deny rules added (every list empty for none). */
    permissions: { allow: string[]; ask: string[]; deny: string[] };
    args: string[];
    /** Every folder the session may write in, `cwd` first (ASSISTANT.md, Folders and access); Claude Code gets each other one as --add-dir. */
    folders: string[];
    /** This start continues a handed-over session: its transcript text, for an agent whose session is seeded with it ("" for none, the start after the handoff only). */
    seed: string;
  }

  /**
   * One of lightcode's own tools: its name (an agent prefixes it with the server's: opencode's
   * `lightcode_AskUser`), what it does, its input's JSON schema, and what kind of call it is, as the
   * views draw it ("question" and "plan" show as their request, not as a call).
   */
  interface ToolCallContext {
    /** The MCP call's own id in the core. */
    callId: string;
    /** The agent's id for the call (`_meta["claudecode/toolUseId"]` for Claude Code; "" when it names none). */
    toolUseId: string;
    /** What ends the call's work when the agent cancels it. */
    onCancel(run: () => void): void;
  }

  interface Tool {
    name: string;
    description?: string;
    input?: unknown;
    category?: string;
    /** The agent plugins whose agents do not see it: those with a tool of their own for the need (`["claude"]` for a question, which Claude Code asks with AskUserQuestion). */
    except?: string[];
    /** A call with its arguments: answers text (a value that is not is sent as JSON), now or as a promise; an error thrown is the call's error. */
    call(args: Record<string, unknown>, ctx: ToolCallContext): unknown;
  }

  /** One of the light agent's tools as `api.toolset.list` names it: its name (Read, Write, Edit, Bash, ...), what it does, and its input's JSON schema. */
  interface ToolsetTool {
    name: string;
    description: string;
    input: unknown;
  }

  /**
   * What `api.toolset.run` answers: the tool's text for the model and whether it failed, and, when
   * it edited a file, the file's path, its text before and after and the patch (with line numbers).
   * Fields not named here are absent; path, oldText, newText and patch come together.
   */
  interface ToolsetResult {
    text: string;
    isError: boolean;
    path?: string;
    oldText?: string;
    newText?: string;
    patch?: string;
  }

  /** A request for the user, as `respond` gets it, and the user's reply. */
  interface AgentRequest {
    id: string;
    category: string;
    name: string;
    callId: string;
  }
  interface AgentReply {
    /** "answered" (answers), "approved" (a plan), "declined" (message says why), "cancelled" (a tool's request went away). */
    state: string;
    answers: { question: string; labels: string[]; text: string }[];
    message: string;
  }

  /**
   * An agent behind the conversation: its functions do what the user asks, and it hands its agent's
   * messages to the conversation as events (api.conversation.apply). `start` starts its process (a
   * `process` event with state "running" says it runs, "ended" that it stopped); `send` writes a
   * message (the conversation has queued it; a `take` event says the agent took it up). Each answers
   * "" or why it could not.
   */
  interface AgentAdapter {
    /** Its id in config.json and `--agent`, and its name as the screen says it. */
    id: string;
    name?: string;
    /** What it offers from the start (a `choices` event changes it); `anyModel` when it takes any model name it is given (Claude Code's aliases). */
    choices?: { anyModel?: boolean; models?: AgentOption[]; efforts?: AgentOption[]; modes?: AgentOption[] };
    /** Start at launch, after /new and in a folder opened, not on the first message: an agent whose models and efforts come with its session. */
    eager?: boolean;
    /** The registry device its process runs on ("" or left out for this machine); the orchestrator profile counts it as a device entry. */
    device?: string;
    start(options: AgentStart): string | void;
    /** `from` is "" for a message the user sent, else what sent it (a finished task's "task"). */
    send(text: string, images: { mediaType: string; data: string; path?: string }[], from?: string): string | void;
    interrupt?(): void;
    /** A message from a plugin's app part to that plugin's agent part in the light agent; false when the agent has no such channel. */
    toAgentPart?(plugin: string, type: string, data: unknown): boolean;
    setMode?(mode: string): string | void;
    setModel?(name: string): void;
    setEffort?(level: string): void;
    respond?(request: AgentRequest, reply: AgentReply): void;
    /**
     * Show session `id` (events), and resume it on the next start. With `drawn`, lightcode has
     * already drawn the history from its own transcript: reopen the session without drawing it
     * again (Claude Code starts with `--resume` and reads no transcript; an ACP agent prefers
     * `session/resume`, and drops the updates a `session/load` replays).
     */
    resume?(id: string, drawn?: boolean): void;
    /**
     * The session's folders changed (`api.folders.add`): stop the agent once the turn ends, so the
     * next start has them on the same session. An agent that gets folders by argument restarts; one
     * that gets them from the operating system's lock (api.scope) restarts too when the lock is
     * made at its start.
     */
    restartAtTurnEnd?(): void;
    /** Forget the session (a new one starts on the next message). */
    reset?(): void;
    /** Read the part of the session before the part shown, and apply all of it again (the conversation's model is a new one); false when there is none. */
    loadEarlier?(): boolean;
    /** Read what the subagent call `callId` ran into the call; false when it is not kept. */
    loadSubagent?(callId: string): boolean;
    /** A line as if its process had written it (tests, replays), or a batch of them separated by newlines. */
    receive?(lines: string): void;
    /** Take back the messages queued and not yet taken up (↑ in an empty composer): a `withdrawn` event gives their texts, [] when none could be. */
    withdraw?(): string | void;
    /** A side question about the session (/btw): `aside` events show it and its answer, which stay out of the conversation. */
    sideQuestion?(question: string): string | void;
    stop?(): void;
    kill?(): void;
    /** Its sessions in `folder`, newest first, as it knows them now (a `sessions` event says the list changed). */
    sessions?(folder: string): AgentSession[];
  }

  /**
   * A tool the agent has, in a `tools` event: its name, the MCP server it comes from (none for the
   * agent's own), the name its calls carry when it is another (`id`: Claude Code's
   * mcp__<server>__<tool>; a call says it in its `tool` fact or its name), and what the mode lets
   * it do: `access` "asks" (each call asks the user), "limited" (only what `scope` names), "denied"
   * (the agent does not offer it), anything else when left out.
   */
  interface AgentTool {
    name: string;
    server?: string;
    id?: string;
    access?: "asks" | "limited" | "denied";
    scope?: string;
  }

  /**
   * A skill the agent has, in a `skills` event: its name, what it is for, where it comes from
   * ("project", "user", a plugin's name, "built-in"), its file ("" for one built into the agent) and
   * the text that calls it from the composer ("/name" for Claude Code; "" for an agent whose skills
   * are asked for in words).
   */
  interface AgentSkill {
    name: string;
    description?: string;
    source?: string;
    path?: string;
    command?: string;
  }

  /** What the views know about a call: its kind (read, edit, run, search, fetch, agent, todo, skill, other), its one line (a skill call's: the skill's name), the files it touches, a command whole, what it wrote, a todo list, a subagent's kind, task and prompt. */
  interface CallFacts {
    category?: string;
    /** The tool it is of, as the agent's list of tools names it, when the call's name is another. */
    tool?: string;
    summary?: string;
    paths?: string[];
    command?: string;
    written?: string;
    todos?: { text: string; state: "done" | "doing" | "todo" }[];
    agentType?: string;
    agentTask?: string;
    agentPrompt?: string;
  }

  /**
   * A change to the conversation (conversation/events.ts). A block is named by `parent` (the call it
   * is under, "" for the turn) and the adapter's own `key`; a call by its `id`. A batch happens when
   * it is applied, unless an `at` event says when (epoch ms: a transcript's own times).
   */
  type ConversationEvent =
    | { type: "at"; ms: number }
    | { type: "process"; state: "running" | "ended" }
    /** The agent compacted its context: what it held, the window's size (when the agent says) and whether it did it on its own. */
    | { type: "compact"; context?: number; contextSize?: number; auto?: boolean }
    | { type: "sessions" }
    | { type: "choices"; anyModel?: boolean; models?: { value: string; name?: string }[]; efforts?: { value: string; name?: string }[]; modes?: { value: string; name?: string }[] }
    | { type: "session"; id?: string; model?: string; cwd?: string; mode?: string; effort?: string; commands?: string[]; earlier?: boolean }
    /** The queued messages the agent took back, for the composer ([] when it was too late for all of them). */
    | { type: "withdrawn"; texts: string[] }
    /** Side question `id`: its question (when new), its answer so far or whole (`done`), or why it failed. */
    | { type: "aside"; id: string; question?: string; text?: string; done?: boolean; error?: string }
    /** The tools the agent has now (each with its MCP server's name, "" for its own) and its MCP servers; `partial` when it lists none of its own. */
    | { type: "tools"; tools: AgentTool[]; servers?: { name: string; status?: string }[]; partial?: boolean }
    /** The skills the agent has now; `partial` while the list is what its plugin found on disk before the agent said (the agent's own come with its start). */
    | { type: "skills"; skills: AgentSkill[]; partial?: boolean }
    | { type: "mode"; mode: string }
    | { type: "status"; status: string }
    | { type: "take"; text: string; parts?: string[] }
    | { type: "takeCommand" }
    | { type: "turn"; text?: string; images?: number; imagePaths?: string[]; prompt?: boolean; notice?: boolean }
    | { type: "ensureTurn" }
    | { type: "startQueued" }
    | { type: "dropQueued" }
    | { type: "closeChildren"; id: string }
    | { type: "info"; fields: Partial<StatusFields> }
    | { type: "close" }
    | { type: "end"; error?: boolean; status?: string; reason?: string; durationMs?: number; costUsd?: number; turnCostUsd?: number; text?: string }
    | ({ type: "block"; parent?: string; key: string; kind: "text" | "thinking" | "tool"; id?: string; name?: string; text?: string } & CallFacts)
    | { type: "text"; parent?: string; key: string; delta?: string; text?: string }
    | { type: "partial"; parent?: string; key: string; json: string }
    | { type: "input"; parent?: string; key: string; input: unknown; name?: string }
    | ({ type: "facts"; id: string } & CallFacts)
    | { type: "finish"; parent?: string; key: string }
    | { type: "result"; id: string; text?: string; images?: number; error?: boolean; size?: number; truncated?: "agent" | "lightcode"; patch?: { oldStart: number; newStart: number; lines: string[] }[] }
    | { type: "edited"; path: string }
    | { type: "prompt"; parent?: string; text: string; images?: number; imagePaths?: string[]; notice?: boolean }
    | { type: "notice"; text: string; tone?: "info" | "error" | "command" | "log"; detail?: string; parent?: string; once?: boolean; ifOpen?: boolean }
    | { type: "task"; id: string; taskId?: string; description?: string; agentType?: string; background?: boolean }
    | { type: "taskUpdate"; id: string; taskId?: string; status?: string; lastTool?: string; description?: string; summary?: string; done?: boolean }
    | { type: "thinkingTokens"; parent?: string; key: string; tokens: number }
    | { type: "request"; id: string; name?: string; callId?: string; input?: unknown; category: "question" | "plan" | "permission" | "access"; permission?: boolean; questions?: { question: string; header?: string; multi?: boolean; options: { label: string; description?: string }[] }[]; plan?: string }
    /** Request `id` is no longer open: withdrawn by the agent, or `answered` without the panel (an answer the user gave before covers it). */
    | { type: "cancelRequest"; id: string; state?: "answered" }
    | { type: "limit"; resetsAt?: number; text?: string }
    | { type: "usage"; model?: string; version?: string; contextUsed?: number; contextSize?: number; costUsd?: number; inputTokens?: number; outputTokens?: number };

  /** A side tab, as its plugin drives it. */
  interface PanelHandle extends Drawn {
    /** Scroll the tab so row `row` shows; in a tree, move the cursor to node `id`, opening `path` first. */
    reveal(row: number | string, path?: string[]): void;
    /** The tree's cursor id ("" for a row panel). */
    cursor(): string;
    /** The tree's open folder ids (none for a row panel). */
    expanded(): string[];
    /** Open exactly `ids` in the tree. */
    setExpanded(ids: string[]): void;
    /** Draw the tree's branch guides on (`true`) or off, redrawing it. */
    setGuides(on: boolean): void;
  }

  /** One of the folder's sessions: a record lightcode keeps for any agent, or a session the chosen agent lists that lightcode never recorded. */
  interface SessionSummary {
    /** The agent's own session id, or for a record without one, lightcode's id. */
    id: string;
    /** lightcode's record id ("" for a session the agent lists and lightcode never recorded). */
    recordId: string;
    /** The agent that ran it ("claude", "opencode", "light-agent"): a row of another agent is resumed with that agent. */
    agent: string;
    /** The agent's own session id ("" before it names one). */
    agentSession: string;
    /** It comes from lightcode's records (false for a session only the agent lists). */
    recorded: boolean;
    /** It has a transcript lightcode can draw, so resuming it needs no history from the agent. */
    hasTranscript: boolean;
    /** The agent's own title for it ("" for none). */
    agentTitle: string;
    firstPrompt: string;
    /** The last prompt sent, the folder it ran in and the model that answered last ("" when the agent does not say). */
    lastPrompt: string;
    cwd: string;
    model: string;
    /** When it started and when it was last written (epoch ms), and its size in bytes (0 when the agent does not say). */
    createdMs: number;
    mtimeMs: number;
    size: number;
    /** What the session cost across its turns. */
    costUsd: number;
    /** The title lightcode keeps for it ("" for none), and who gave it: "claude" or "user". */
    storedTitle: string;
    titleBy: string;
  }

  /** What lightcode keeps for a session in the project's .lightcode/. */
  interface SessionRecord {
    title: string;
    /** "claude" or "user". */
    titleBy: string;
    /** The commit HEAD was on when the session started ("" before its first turn). */
    baseCommit: string;
    /** The file the code column last showed in it (folder-relative; "" for none). */
    file: string;
    /** What the session cost across the agent's processes, its thinking tokens, the model and effort it ran on, its context window (0: not seen). */
    costUsd: number;
    thinkingTokens: number;
    model: string;
    effort: string;
    contextWindow: number;
    /** The agent the session belongs to ("claude", or a plugin agent's id); "" in a record from before it was kept. */
    agent: string;
  }

  /** A subagent the session called. */
  interface Agent {
    /** Its call's tool use id (what openAgent takes). */
    id: string;
    /** Its kind (subagent_type) and the task it was given. */
    type: string;
    description: string;
    status: "running" | "done" | "failed" | "interrupted";
    /** The tool it is using now (while it runs), and what it reported or handed back. */
    lastTool: string;
    summary: string;
    /** How many steps of it the session holds. */
    steps: number;
  }

  /** A file changed against the compare base. */
  interface Change {
    /** Relative to the folder. */
    path: string;
    /** The git mark: M, A, D, R, U (untracked) or ! (conflict). */
    mark: string;
    added: number;
    removed: number;
    /** Git cannot count its lines. */
    binary: boolean;
    /** When it last changed (epoch ms; 0 when unknown, a deleted file). */
    changedMs: number;
    /** The agent edited it in this session. */
    byAgent: boolean;
  }

  interface Api {
    /** The plugin's id. */
    readonly id: string;
    commands: {
      add(command: Command): void;
      /** Run any registered command ("/files changed"); false when none has that name. */
      run(text: string): boolean;
      /** Drop this plugin's command `name` (one it replaced comes back); false when the plugin has none of that name. */
      remove(name: string): boolean;
    };
    keys: {
      /**
       * Bind `spec` in `scope` ("" anywhere, a column "chat" | "side" | "tools" | "code", or a tab
       * id); `hint` shows in the status bar while the scope is active; `run` answers true when it
       * took the key. A spec of "" is a hint alone. The key is an action named `<plugin>:<spec>`;
       * an action with a name of its own is `action`.
       */
      add(spec: string, scope: string, hint: string, run?: (key: Key, count: number) => boolean): void;
      /**
       * A keymap layer: its entries come before the actions' default keys (and a plugin's later
       * layer before an earlier one; the user's keys.json before all) while it is on, which it is
       * from the start. A vi mode is a layer turned on and off.
       */
      layer(id: string, table: Keymap): { on(): void; off(): void };
      /** Add an action; a later one of the same id replaces the earlier (a plugin can replace the core's). */
      action(action: ActionDef): void;
      /** Run action `id` by name, `count` times over (1 by default), as a key would; false when there is none or it did not take it. */
      run(id: string, count?: number): boolean;
      /**
       * A keymap the plugin brings, for /keymap (and config.json's "keymap"): the plugin turns its
       * layers on when `state.keymap()` names it, at activate and on the `keymapChanged` hook.
       */
      keymap(keymap: { id: string; name?: string }): void;
    };
    /** The chat's composer, for a keymap plugin that edits it (a vi mode). */
    composer: {
      /** Its lines and caret (`col` counts graphemes, `lightcode.util.graphemes`), whether it is empty, and whether the suggestion strip shows or the request panel is open (their keys come first then). */
      get(): { lines: string[]; row: number; col: number; empty: boolean; strip: boolean; panel: boolean };
      /** Its lines and caret (clamped); completion follows as after a key. */
      set(lines: string[], row: number, col: number): void;
      insert(text: string): void;
      /** The composer's border title ("You"): a mode indicator. */
      setLabel(text: string): void;
    };
    /** A request opened in the request panel: each one once, with what to describe it. */
    on(hook: "requestOpened", listener: (request: RequestOpened) => void): void;
    on(hook: Hook, listener: () => void): void;
    /** A message in the status bar for a while (and the log). */
    tell(text: string): void;
    /** A line in the log. */
    note(text: string): void;
    ui: {
      panel(panel: Panel): PanelHandle;
      /**
       * A tab column of this plugin's own, beside the harness's columns: shown while a panel names it
       * (`panel({ column: id })`), one tab at a time, gone when the plugin is.
       * `order` places it among the columns (the chat 0, the tools 0.5, the files 1, the code 2).
       */
      column(column: { id: string; title?: string; order?: number }): void;
      /**
       * Light's Table laid out at `width`: its header row, then a row per item (`selected` the id
       * drawn filled). `ids` holds the id each row stands for ("" for the header), so a panel's
       * `press(row)` finds its item. A column's `width` is cells (1 and up), a share of what is left
       * (under 1), or 0 for an equal share; `min` its least cells.
       */
      table(columns: { title: string; width?: number; min?: number; align?: "left" | "right"; fg?: string }[], rows: { id: string; cells: string[]; fg?: string; dim?: boolean; bold?: boolean }[], width: number, selected?: string): { rows: Row[]; ids: string[] };
      /**
       * Light's Agenda laid out at `width`: overdue items first, then Today, Tomorrow, each later
       * day, and done items of past days under Earlier. `due` is epoch ms, `hasTime` shows its time
       * (a date without one is due all that day), `now` the moment it is (now by default). A
       * heading's id is "".
       */
      agenda(items: { id: string; title: string; due: number; hasTime?: boolean; detail?: string; done?: boolean }[], width: number, now?: number, selected?: string): { rows: Row[]; ids: string[] };
      /** Light's Lanes laid out at `width`: lanes side by side, each card a title and a detail line. Its rows' ids are "": a row crosses every lane. */
      lanes(lanes: { title: string; cards: { id: string; title: string; detail?: string; fg?: string }[] }[], width: number, selected?: string): { rows: Row[]; ids: string[] };
      band(band: Band): Drawn;
      segment(segment: Segment): void;
      /** A row of the menu bar, running its action as the key bound to it would (label "-" is a separator). */
      menu(entry: MenuContribution): void;
      /** Replace this plugin's rows under `menu` with `rows` ([] removes them); the bar draws again. */
      menus(menu: string, rows: MenuRow[]): void;
      /** Write `text` to the user's terminal as it is, through the write the clipboard and notifications use. */
      write(text: string): void;
      /** A notice in the chat, as /help answers: `text` shown, `detail` when it is opened. */
      notice(text: string, detail?: string): void;
      /**
       * A list the user picks one row from: a Select in the request panel (the default), or `at`
       * "dropdown" a layer under the status bar cell pressed (or the active column when a key
       * opened it), `filter` narrowing it by what is typed and `keys` keys that close it answering
       * their name. Answers the item's `value` (or the text typed instead) and the `key` that
       * closed it: "enter" for a normal pick, one of `keys`, "" when dismissed.
       */
      choose(options: {
        title?: string;
        items: { value: string; label?: string; detail?: string }[];
        filter?: boolean;
        at?: "panel" | "dropdown";
        keys?: string[];
      }): Promise<{ value: string; key: string }>;
      /** Move column `id` to `index` among the columns, kept for the next run; false for an unknown id or a position it is already at. */
      moveColumn(id: string, index: number): boolean;
      /** Ring the terminal's bell (BEL), which terminals turn into a sound, a flash or an urgent hint. */
      bell(): void;
      /**
       * A notification written through the terminal (an OSC sequence), so it reaches the user's own
       * terminal locally and over SSH. `protocol` is "osc777", "osc9", "osc99", or anything else for
       * no write; controls in `title` and `body` become spaces, each is cut to 200 characters, and in
       * osc777 a ";" becomes ",".
       */
      notify(title: string, body: string, protocol: string): void;
      /** Whether the user's terminal window has the focus, from the terminal's focus reports (mode 1004); null when it has sent none (a terminal or multiplexer without them). */
      focused(): boolean | null;
      /** Whether a dropdown pick is open over the screen (`choose` with `at: "dropdown"`). */
      choosing(): boolean;
      /** Draw a segment any plugin added (null when none has the name). */
      drawSegment(name: string, ctx: SegmentContext): Run[] | null;
      /** Press a segment any plugin added; false when it has no press. */
      pressSegment(name: string): boolean;
    };
    process: {
      /** Run `command` under `sh -c` with `input` on its stdin, killed past `timeoutMs` (2 s by default). */
      run(command: string, input?: string, timeoutMs?: number): Promise<{ code: number; out: string; err: string; timedOut: boolean }>;
      /**
       * Start `command` (the program, then its arguments) and keep it running: its output reaches
       * `lines` in batches, its end `exit`, what it writes to stderr (or why it did not start) `error`.
       * It ends with stop (its input closed, killed after `graceMs`), kill, or when the plugins load again.
       */
      /**
       * With `scoped`, the program runs locked to the session's folders (`api.scope`): it and every
       * process it starts may write only inside them and the paths config.json's scope keeps
       * writable; the rest of the disk reads as usual and the network is open. An agent plugin
       * starts its agent scoped. Without a lock available (or with "scope": "off") it runs as usual.
       */
      /**
       * With `device`, the command runs on that device of the registry (`Devices`, DEVICES.md), an
       * `ssh` or `vm` one, over its shared connection: the ssh client stays open here and its stdin,
       * stdout and stderr are the process's. `cwd` is ignored (the command runs on the worker: put a
       * `cd` in it or pass a folder flag) and `scoped` is off (the session's folder lock cannot wrap
       * a process on another machine). A stopped VM is started first. `forwards` are reverse
       * forwards from a worker port to a local one; `forward(remotePort, localPort)` hears the port
       * ssh allocated when `remotePort` is 0, and ssh's own stderr lines do not reach `error`.
       */
      spawn(
        command: string[],
        options?: { cwd?: string; scoped?: boolean; device?: string; forwards?: { remotePort: number; localPort: number }[] },
        handlers?: {
          lines?(lines: string[]): void;
          exit?(code: number): void;
          error?(text: string): void;
          forward?(remotePort: number, localPort: number): void;
        },
      ): ProcessHandle;
    };
    /** Whether the session's agent is locked to its folders, and how (ASSISTANT.md, Folders and access). */
    scope: {
      /**
       * `locked` when a scoped process runs under the operating system's lock: `how` is "bwrap"
       * (Linux) or "sandbox-exec" (macOS); otherwise `why` says why it is not ("scope is off in
       * config.json", "bwrap is not installed"). `writable` are the paths kept writable besides the
       * session's folders.
       */
      state(): { locked: boolean; how: string; why: string; writable: string[]; answers: "user" | "assistant"; rules: string[] };
    };
    /** The folders the session may write in. */
    folders: {
      /** The session's folders, the one it started in first. */
      list(): string[];
      /**
       * Add `path` (absolute, an existing folder, its links resolved) to the session's folders.
       * The agent gets it once its turn ends (its process restarts with the session resumed) and a
       * folder.add event records it. Answers false for a path that is not a folder or is one already.
       */
      add(path: string): boolean;
    };
    /** An agent the conversation can talk to (chosen with "agent" in config.json or `--agent`). */
    agents: {
      register(agent: AgentAdapter): void;
      /** Drop agent `agentId` this plugin brought; false when it is the one the conversation talks to now. */
      unregister(agentId: string): boolean;
      /** Mark agent `agentId` as kept while its worker is away (its name says "(offline)"), or clear that when it returns. */
      offline(agentId: string, offline: boolean): boolean;
    };
    /**
     * Files: reads anywhere; writes and removes only inside the session's folders of a trusted folder,
     * never in lightcode's store or a `.git` folder, with `..` and the parent's links resolved first;
     * paths absolute, answered at once. Watches poll once a second while the plugin runs.
     */
    fs: {
      /** The user's home folder, and an environment variable ("" when unset). */
      home(): string;
      env(name: string): string;
      /** The path of the running lightcode (what a new terminal runs to open a session). */
      executable(): string;
      /** `path` with its links resolved when it exists, as given otherwise. */
      realpath(path: string): string;
      /** A folder's entries, by name, with their size and when they changed; [] when it cannot be read. */
      list(dir: string): { name: string; file: boolean; size: number; mtimeMs: number }[];
      /** A file's size and when it changed; null when there is none. */
      stat(path: string): { size: number; mtimeMs: number } | null;
      /** `length` bytes from `start`, as text ("" when it cannot be read). */
      read(path: string, start: number, length: number): string;
      /** A whole file as text (8 MB at most); null when it cannot be read. */
      text(path: string): string | null;
      /**
       * The lines that end before byte `before` (-1: the file's end, leaving out a line still being
       * written), in a window of about `maxBytes` that starts at a line (grown when one line is
       * longer), lines starting with a prefix in `skip` left out. `start` 0: nothing is before it.
       */
      window(path: string, before?: number, maxBytes?: number, skip?: string[]): { lines: string[]; start: number; end: number; size: number };
      /**
       * Write `text` as the whole of `path`, making its folders, atomically (a temp file beside it,
       * then renamed). Only inside one of the session's folders (`api.folders`) of a trusted folder,
       * never inside the lightcode store or a `.git` folder; `..` and the parent's links are resolved
       * before checking. False when refused or failed, with the reason in the run's log.
       */
      write(path: string, text: string): boolean;
      /** Remove the file at `path`, under the same rules as `write`. False when refused or failed, the reason in the run's log. */
      remove(path: string): boolean;
      /**
       * Run `listener` when the file or folder at `path` changes, checked once a second while the
       * plugin runs (for a folder, its entries' names, sizes and mtimes); one change calls it once.
       * The watch ends when the plugin is reloaded or switched off, or with `stop()`.
       */
      watch(path: string, listener: () => void): { stop(): void };
    };
    /** The conversation as an agent's adapter changes it. */
    conversation: {
      /**
       * Apply events (one, or a list: one call per batch of the agent's messages); answers how many
       * applied. `agent` names the agent adapter that sent them when a plugin brings more than one,
       * so a late batch from an agent the conversation left is dropped.
       */
      apply(events: ConversationEvent | ConversationEvent[], agent?: string): number;
      /**
       * Apply a subagent run's events (one, or a list) under call `callId` of the open turn: the
       * conversation's model only, never its status. A call whose turn has closed takes nothing
       * unless `historical` reads a transcript back into it; an event with no parent is the call's own.
       */
      subagent(callId: string, events: ConversationEvent | ConversationEvent[], historical?: boolean): number;
      /**
       * Put a request to the user for one of lightcode's own tools (a request event's fields, without
       * its type and id), under `parent` when it names a call: the panel shows it, and the reply comes
       * here, not to the agent. Its state is "cancelled" when the request went away first (its turn
       * ended, the chat was cleared).
       */
      ask(request: { category: "question" | "plan" | "access"; name?: string; permission?: boolean; input?: unknown; questions?: { question: string; header?: string; multi?: boolean; options: { label: string; description?: string }[] }[]; plan?: string }, parent?: string): Promise<AgentReply>;
      /** A message from plugin `plugin`'s agent part in this session to its app part: the listeners it registered with agentPart.on of `type`. */
      fromAgentPart(plugin: string, type: string, data?: unknown): number;
    };
    /**
     * lightcode's own tools, which agents call over MCP (lightcode's server listens on 127.0.0.1; each
     * agent's plugin has a token of its own). An agent's plugin offers the server to its agent, which
     * sees the tools not excepted for that plugin; a tool an agent has its own for is excepted (Claude
     * Code keeps AskUserQuestion and ExitPlanMode).
     */
    tools: {
      add(tool: Tool): void;
      /** Drop this plugin's tool `name`, if it has one. */
      remove(name: string): void;
      /** Where the server listens, the headers that let this plugin's agent in, the tools it sees and a config file naming the server (Claude Code's --mcp-config shape, readable by the user alone; "" when it could not be written), once it listens; null with no tools for it, or when it cannot listen. */
      server(): Promise<{ url: string; headers: { name: string; value: string }[]; tools: { name: string; category: string }[]; file: string } | null>;
      /** The same server for this plugin's agent, its tools limited to the ones named (every tool it sees when the list is empty). */
      serverFor(names: string[]): Promise<{ url: string; headers: { name: string; value: string }[]; tools: { name: string; category: string }[]; file: string } | null>;
    };

    /**
     * The light agent's own file and shell tools, run in the session's folder for a plugin: Read, Write,
     * Edit, Bash, BashOutput, BashStop, Grep, Glob and LS. They are the tools the light agent
     * uses, with the same rules (Edit reads first, Bash keeps its background jobs). The namespace
     * runs what it is asked and puts no request to the user: a plugin serving them to an agent on
     * another machine asks for each call that needs one, then calls run.
     */
    toolset: {
      /** The nine tools, each with its name, description and input schema. */
      list(): ToolsetTool[];
      /** Run tool `name` with `input` (the schema's fields) in the session's folder; answers its text, whether it failed, and the change when it edited a file. */
      run(name: string, input: Record<string, unknown>): Promise<ToolsetResult>;
    };
    /** The session's journal (none with --ephemeral, or without a store). */
    records: {
      /**
       * Keep a note about the session: `tag` says what kind, `by` who wrote it ("agent" by default).
       * The text is trimmed and cut to 2000 characters; an empty text or an unknown tag is refused.
       * Answers false when the conversation has no journal, true when the note was kept.
       */
      note(tag: "decision" | "finding" | "outcome" | "blocker" | "remember" | "user", text: string, by?: "agent" | "user"): boolean;
      /**
       * Record a Task subagent run (one in a process of its own) when it ends: its call id, agent,
       * model and description, its time and cost, its tokens, and how it ended ("done", "failed" or
       * "stopped"). Its cost and tokens join the session meta's subagent totals, apart from its turns'.
       * Answers false when the conversation has no journal.
       */
      subagentRun(run: { id: string; agent: string; model?: string; description?: string; ms?: number; costUsd?: number; tokensIn?: number; tokensOut?: number; cacheRead?: number; cacheWrite?: number; outcome?: string }): boolean;
      /** Every session the records keep, newest first, filtered by project id, a folder among its folders, state, agent, or updated since (epoch ms). */
      sessions(filter?: { project?: string; folder?: string; state?: string; agent?: string; since?: number }): RecordSession[];
      /** One session by its key (`<agent>-<id>`), with its timeline's latest `limit` events (100 when left out) at or after `since`; null for an unknown key. */
      session(key: string, since?: number, limit?: number): { meta: RecordSession; events: RecordEvent[] } | null;
      /** Cost and tokens by project, day or session, from turns that ended at or after `since` (everything when left out). */
      cost(by: "project" | "day" | "session", since?: number): RecordCost[];
      /** How turns ended since `since`, for one project or all. */
      outcomes(since?: number, project?: string): RecordOutcomes;
      projects(): RecordProject[];
      /** Tasks at their latest revision, filtered by project, state, a session that worked on it, kind, source, or updated since. */
      tasks(filter?: { project?: string; state?: string; session?: string; kind?: string; source?: string; since?: number }): RecordTask[];
      /** The project a folder belongs to (its real path's repository, or the path itself). */
      projectOf(folder: string): RecordProject;
      /** RECORDS.md: where the records are, what each file and event holds, and how to read them. */
      guide(): string;
    };
    /**
     * The hub (`lightcode --hub`, ASSISTANT.md): the lightcodes running now, messages into them, and
     * the tasks it keeps. Every call answers null, false or an empty list when no hub runs; a test or
     * another program hosting the app never reaches the user's hub.
     */
    hub: {
      /** A hub answering: the one running, or one started now when `start` is true. */
      ensure(start?: boolean): Promise<boolean>;
      /** The lightcodes registered with the hub, with each one's harness (an empty list without one). */
      live(): Promise<LiveSession[]>;
      /** The hub's workers, with what each last answered to `lightcode --node-info` (an empty list without one). */
      workers(): Promise<Worker[]>;
      /** Send `text` to a running session (its key, or its pid as text) as this session's message, never the user's: it runs as a turn when that session is idle and waits in its queue when a turn runs. */
      send(target: string, text: string): Promise<{ delivered: boolean; queued: boolean; why: string }>;
      /** Add a task to a project (state "todo" unless given); starts a hub when none runs (never in a test, a selftest or --ephemeral); null when none answers or the change is refused. */
      addTask(task: { project: string; title: string; state?: string; note?: string; sessions?: string[]; due?: number; hasTime?: boolean; kind?: string; link?: string; source?: string }): Promise<RecordTask | null>;
      /**
       * Start a new session in `folder`: the hub runs a lightcode there in a pseudo-terminal of its
       * own, with `prompt` as its first message (none when ""), on `agent` (the folder's default when
       * left out), resuming `resume` when given. It shows in `live()` once it starts; the user sees it
       * with `lightcode --attach <key or pid>`. An untrusted folder asks the user to trust it there
       * first. With `task`, the session works on that task (a task id in the folder's project) and the
       * task follows its state. With `worker`, the agent runs on that worker (a worker's name or id,
       * or "any" to pick the least loaded one that can run it); the hub refuses when the worker is
       * unknown, offline or cannot run the agent. With `harness` (coding, assistant or jobs), the child
       * starts with `--harness <harness>`; left out, it chooses the folder's own. Answers the new
       * lightcode's pid, or why there is none.
       */
      dispatch(folder: string, prompt: string, agent?: string, resume?: string, task?: string, worker?: string, harness?: string): Promise<{ ok: boolean; pid: number; why: string }>;
      /**
       * The assistant's answer to session `target`'s request for write access to `path` (the
       * assistant's alone: from any other session it is refused). Answers whether the session took it.
       */
      answerAccess(target: string, path: string, grant: boolean, reason: string): Promise<{ ok: boolean; why: string }>;
      /** Change a task: the fields given replace its own (`sessions` replaces the list; `due: 0` clears the due date; fields left out keep their value); starts a hub when none runs (never in a test, a selftest or --ephemeral); null when none answers, the id is unknown or the state is not one of the six. */
      updateTask(task: { project: string; id: string; title?: string; state?: string; note?: string; sessions?: string[]; due?: number; hasTime?: boolean; kind?: string; link?: string; source?: string }): Promise<RecordTask | null>;
    };
    /** Call `run` every `ms` while the plugin runs. */
    every(ms: number, run: () => void): void;
    /** Call `run` once, `ms` from now, if the plugin still runs. */
    after(ms: number, run: () => void): void;
    state: {
      /** The branch, and the git marks and lines changed ([added, removed, binary]) by path, against the compare base. */
      folder(): { branch: string; repo: boolean; truncated: boolean; marks: Record<string, string>; counts: Record<string, [number, number, boolean]> };
      /** Every file of the folder. */
      paths(): string[];
      /** The changed files, newest first (the watcher's batches and Claude's edits give the times, a file's mtime before either). */
      changes(): Change[];
      /** The side tabs' ids, left to right. */
      panels(): string[];
      /** The watcher's latest batch, for folderChanged listeners: what changed, whether files came or went, whether git's own files changed. */
      batch(): { paths: string[]; structure: boolean; git: boolean };
      base(): { base: string; kind: string; name: string };
      /** The active column; the tab it shows when it is a tab column, else the files column's; the folder. */
      active(): { column: string; panel: string; folder: string; folderName: string };
      /** Claude Code's status line input for the session. */
      info(): StatusInfo;
      /** Whether this is the real app, not a test or a selftest: desktop alerts run only here. */
      real(): boolean;
      /** The harness this start is (coding, assistant): its name, the app's word in the terminal's title, and light agent's prompt, built-in tools and context file names. */
      harness(): { name: string; title: string; lightAgent: { prompt: string; tools: string[]; context: string[] } };
      /** The app's identity: its name, its MCP server's name (tools are `mcp__<mcpServer>__<Tool>`) and its project folder's name. */
      app(): { name: string; mcpServer: string; projectFolder: string };
      /** The status bar's message, or the key hints when there is none. */
      note(): string;
      /** The status bar's message alone, "" when there is none. */
      message(): string;
      /** The keymap in use: "default", or the id a plugin's brought. */
      keymap(): string;
      /** The screen as drawn: the named columns (every column for []) each cropped to its cells, the band under them included; refused where nothing draws. */
      screen(columns: string[]): string;
      /** The last `n` lines of the log (every kept line for 0, 300 at most): notes, the status bar's messages, plugin errors. */
      log(n: number): string[];
      /** Every command, by name, with the plugin that added it. */
      commands(): { name: string; usage: string; help: string; owner: string }[];
      /** The columns left to right, and which is active. */
      columns(): { id: string; title: string; active: boolean }[];
    };
    /** The plugins as the runtime holds them, for the harness plugin: what runs and what failed, a file reloaded, a source checked before it is saved, the API's own documents. */
    plugins: {
      /** Every plugin registered, built-in first, with its file and state, and the last errors loading or running plugins. */
      list(): { plugins: PluginInfo[]; errors: string[] };
      /** Evaluate `file` again once the running call returns (a plugin folder's file, relative to the project folder or absolute; "" for every plugin, which restarts the agent on its session). "" when taken, else why not. */
      reload(file: string): string;
      /** Evaluate `code` (named `file` in its messages) in a context of its own, nothing registered: what it would define, its errors and warnings. */
      check(code: string, file: string): PluginCheck;
      /** The plugin guide (PLUGINS.md) and the API's types (lightcode.d.ts), as the binary carries them. */
      api(): { guide: string; types: string };
    };
    /** The project folder, `.lightcode/` (PLUGINS.md, "The project folder"). */
    harness: {
      info(): HarnessInfo;
      /** Write the project folder's skeleton where a file is missing (prompt.md, plugins/example.js, config.json, Claude Code's skill for lightcode): the paths written. */
      init(): string[];
    };
    actions: {
      focus(column: string): void;
      showPanel(panel: string): void;
      quit(): void;
      openFolder(path: string): void;
      /** Read the file list again. */
      loadFiles(): Promise<void>;
      /** Read git status and the line counts again. */
      loadStatus(): Promise<void>;
      setBase(base: string, kind: string, name: string): void;
      /** A path Claude named, relative to the folder ("" outside it). */
      relative(path: string): string;
    };
    /** The system clipboard (OSC 52, or xclip/xsel/wl-copy where the terminal does not take it; config.json's "clipboard"). */
    /**
     * The detail column, whoever plays its role (lightcode's code column): a subagent's steps or a
     * call's page, a page of markdown, the tab shown, the view back at its top. Without the role
     * every call does nothing.
     */
    detail: {
      /** Show subagent `id`'s steps in a tab of its own. */
      openAgent(id: string): void;
      /** Show tool call `id`'s page in a tab of its own. */
      openCall(id: string): void;
      /** `text` rendered as the chat renders markdown, under `title`, in place of what was shown. */
      markdown(title: string, text: string): void;
      /** The tab shown: its id (the call id for a subagent or call tab), what it is, and its short title. */
      activeTab(): { id: string; kind: "code" | "agent" | "call"; title: string };
      /** The view shown back at its top. */
      toTop(): void;
    };
    clipboard: {
      /** Put `text` on it; "" when it went, else why not (also said in the status bar). */
      copy(text: string): string;
      /** The texts lightcode copied during this run, newest first, at most 50; in memory only. */
      history(): string[];
    };
    /** The core's own widgets, mounted as columns by the plugin that owns their role. */
    widgets: {
      /**
       * The chat widget as this plugin's column, `width(cols)` cells wide (half the terminal by
       * default); it plays api.chat's role. Claude's open question or plan takes a line from the
       * composer, else `onLine` gets it.
       */
      chat(column: { title?: string; order?: number; width?(cols: number): number; onLine?(text: string): void }): void;
      /** The code widget as this plugin's column; it plays api.code's role for every plugin. `onWrap` hears its wrap switch. */
      code(column: { title?: string; order?: number; onWrap?(wrap: boolean): void }): void;
      /** The Tools tab (Claude's tool calls, each with its clock) as this plugin's tab of the tools column, at `order` among its tabs. */
      tools(tab: { title?: string; order?: number }): void;
    };
    chat: {
      /** Send a message to the agent as the composer does (commands included), never as an answer to an open request. */
      submit(text: string): void;
      /** Show the conversation from its end. */
      showChat(): void;
      /** Show request `id` in the request panel, the chat column focused (a desktop notification's click). */
      showRequest(id: string): void;
      /** Load the conversation's earlier part (it is read from its end). */
      loadEarlier(): void;
      toTop(): void;
      toEnd(): void;
    };
    /**
     * The devices lightcode knows (DEVICES.md). Every call that acts on a device runs outside the
     * session's folder lock, so it opens a request of category "device" for the user (allow once,
     * for this session, for this project, always, or deny) unless a grant already covers it; a
     * call the user denied answers ok false with why. Answers come later as promises.
     */
    devices: {
      /** The devices, with their status as last checked (a check runs at most every 30 s). */
      list(): Promise<Device[]>;
      /** Run `command` (a shell line) on a device: over SSH, as `adb -s <serial> shell` for an android, or here; in `cwd` when given; killed after `timeoutMs` (60 s when left out). */
      run(device: string, command: string, cwd?: string, timeoutMs?: number): Promise<DeviceResult>;
      /** Copy a local file or folder to a device (scp, adb push), or back (scp, adb pull). */
      push(device: string, from: string, to: string): Promise<DeviceResult>;
      pull(device: string, from: string, to: string): Promise<DeviceResult>;
      /** The phones an ssh device sees (`adb devices -l` and `fastboot devices` there), or this machine sees when the device is local, as candidates attached through it (`via`); only lists, so it does not ask. */
      scan(device: string): Promise<Device[]>;
      /** Copy the session's project to an SSH device with rsync (`~/lightcode-devices/<project name>/`: its tracked and untracked files that git does not ignore, or its files minus node_modules, .git, dist and target when it is no repository), answering that folder. Only an SSH device takes it. */
      sync(device: string): Promise<DeviceResult>;
      /** Open a forward from `remotePort` on the device to `localPort` here (0 picks a free one), over its shared SSH connection and on loopback at both ends: a server the agent starts there is reached at `http://127.0.0.1:<local>`. Asks like DeviceRun unless a grant covers the device; answers the local port, or an error. */
      forward(device: string, remotePort: number, localPort?: number): Promise<number>;
      /** Close the forward of `remotePort` on the device; false when none was open. */
      unforward(device: string, remotePort: number): Promise<boolean>;
      /** The forwards open now, every device's. */
      forwards(): Promise<DeviceForward[]>;
    };
    sessions: {
      /** The folder's sessions with the agent, newest first. */
      list(): SessionSummary[];
      /** Moves when the agent said its list changed. */
      rev(): number;
    };
    /** lightcode's own records (none with --ephemeral). */
    store: {
      session(id: string): SessionRecord | null;
      /** Keep `fields` for session `id`; false when there is no store. */
      updateSession(id: string, fields: Partial<SessionRecord>): boolean;
      /** Keep a skill run that ended in the folder's records (by the chosen agent's session and the run's call, or a typed run's start, so keeping it again writes over it); false when there is no store or session. */
      saveSkillRun(run: { skill: string; callId: string; state: string; startedMs: number; endedMs: number; calls: number }): boolean;
      /** Each skill's runs kept in the folder across its sessions: how many, how many the user typed, how many failed, when the last started. */
      skillUsage(): { name: string; runs: number; typed: number; failed: number; lastMs: number }[];
      /** A Task run's transcript kept under the project for session `session`, call `callId` ("" for none). */
      taskTranscript(session: string, callId: string): string;
      /** Keep a Task run's transcript under the project; false when there is no store. */
      saveTaskTranscript(session: string, callId: string, text: string): boolean;
      /** Keep the chosen agent's rate limits as it reported them (percent used, -1 unknown; resets in epoch seconds). */
      saveLimits(limits: { fiveHourPct: number; fiveHourResets: number; weekPct: number; weekResets: number }): boolean;
    };
    /** Short titles Claude writes for sessions, with a small model, one request at a time (Claude Code's sessions only). */
    titles: {
      configure(enabled: boolean, model: string): void;
      /** Ask for session `id`'s title from its first exchange (once, unless `again`); whether it was asked (never while another agent is chosen). */
      request(id: string, prompt: string, reply: string, again?: boolean): boolean;
      /** Called with each title Claude wrote. */
      onTitle(run: (id: string, title: string) => void): void;
    };
    /** The conversation with the agent (Claude Code, or one a plugin brings). */
    agent: {
      /** Which agent: its id in config.json and `--agent`, and its name as the screen says it. */
      info(): { id: string; name: string };
      /** The models, efforts and modes the agent offers ([] for a list it does not name: Claude Code takes any model alias). */
      choices(): { models: AgentOption[]; efforts: AgentOption[]; modes: AgentOption[] };
      /** The model alias the next start uses ("opus[1m]"; "" for the agent's default). */
      modelName(): string;
      /** Set the model for the next start without switching (a new session's default). */
      useModel(name: string): void;
      /** Switch the model: live when the agent runs, kept in the session's record. */
      setModel(name: string): void;
      /** The model's name for the screen ("Opus 5.5 1M"). */
      modelLabel(): string;
      /** The model the agent reported ("" before it started). */
      reportedModel(): string;
      started(): boolean;
      running(): boolean;
      /** The effort the agent reports, else the one asked for. */
      effort(): string;
      setEffort(level: string): void;
      /** The agent's mode (Claude Code's: "bypassPermissions", "plan", ...). */
      mode(): string;
      /** Switch modes, starting the agent if needed; "" or why not. */
      setMode(mode: string): string;
      /** The session's approval mode: "ask", "auto", "plan" or "full". */
      approval(): string;
      /** The mode plan was entered from, kept for the next run; "" when none was kept. */
      approvalBefore(): string;
      /** Set the session's approval mode; "" or why not. */
      setApproval(mode: string): string;
      interrupt(): void;
      /**
       * Send a message (images it names by path attached); `error` is "" when sent. `from` is ""
       * or absent for a message the user sent, else what sent it (a finished task's "task"): the
       * core does not fire `messageSending` for it.
       */
      send(text: string, options?: { from?: string }): { error: string; images: number };
      /** Start over with a new session. */
      reset(): void;
      resume(id: string, title?: string): void;
      sessionId(): string;
      title(): string;
      setTitle(title: string): void;
      firstExchange(): { prompt: string; reply: string };
      /** The agent's edits: a counter that moves with each, the last path and every path edited (folder-relative). */
      edits(): { seq: number; last: string; edited: string[] };
      /** The commit HEAD was on at a new session's first message ("" before). */
      headAtStart(): string;
      setHeadAtStart(sha: string): void;
      /** When the session started (epoch ms; 0 when unknown). */
      startMs(): number;
      /** Messages waiting for the turn to end. */
      queued(): number;
      /**
       * How the last turn ended ("ok", "error", "interrupted" or "limit"; "" before one did), why
       * ("" when it ended ok), and how many have ended. A plugin hears each end on `turnEnded`.
       */
      lastTurn(): { outcome: string; reason: string; ended: number };
      /** The session's subagents, in the order they were called. */
      agents(): Agent[];
      /** Ask the agent a side question (/btw), answered in the chat and kept out of the conversation; "" or why not. */
      sideQuestion(question: string): string;
      /**
       * The tools the agent has, as its plugin last said (`known` false before it said), each with
       * the MCP server it comes from ("" for the agent's own), and its MCP servers; `ownKnown` false
       * when the agent lists none of its own.
       */
      tools(): { known: boolean; ownKnown: boolean; tools: { name: string; server: string; access: string; scope: string; calls: number }[]; servers: { name: string; status: string }[]; programs: { program: string; calls: number }[] };
      /**
       * The skills the agent has, as its plugin last said (`known` false before it said; `partial`
       * while the list is what the plugin found on disk before the agent started), each with
       * where it comes from, its file and the text that calls it; and the session's skill runs, oldest
       * first: a call that loaded a skill (`callId`, what openCall takes), or a skill the user typed
       * (`callId` ""), where it stands (running, done, failed, stopped), when it started and ended
       * (epoch ms; 0 for not yet) and how many calls the turn made after it.
       */
      skills(): { known: boolean; partial: boolean; skills: { name: string; description: string; source: string; path: string; command: string }[]; runs: { name: string; callId: string; state: string; startedMs: number; endedMs: number; calls: number }[] };
    };
    /** The messages between this plugin's app part and its agent part in the harness. */
    agentPart: {
      /** A message of `type` from this plugin's agent part in the current session; answers a function that stops the listening. */
      on(type: string, listener: (data: unknown) => void): () => void;
      /** Send `data` to this plugin's agent part in the current session; false when the agent has no such channel. */
      send(type: string, data?: unknown): boolean;
    };
    settings: {
      /** The plugin's section of config.json, null when it has none. */
      section(): unknown;
      /** What the plugin kept last run (~/.lightcode/state.json), null for nothing. */
      state(): unknown;
      setState(value: unknown): void;
    };
  }

  /** A plugin the runtime registered: its state is "running", "failed" (`problem` says why), "off" (config.json), "replaced" (a later file's plugin has its id) or "stopped". */
  interface PluginInfo {
    id: string;
    file: string;
    state: string;
    problem: string;
  }

  /** What checking a plugin source found: whether it loads, the plugins it defines with what they require, its errors, and what to look at. */
  interface PluginCheck {
    ok: boolean;
    plugins: { id: string; requires: string[] }[];
    errors: string[];
    warnings: string[];
  }

  /** The project folder as it stands: present or not, trusted or not, its plugin files, its prompt, the user's prompt and its config beside the user's with the result of one over the other, and the tools the agent sees. */
  interface HarnessInfo {
    folder: string;
    dir: string;
    present: boolean;
    trusted: boolean;
    plugins: string[];
    prompt: { path: string; length: number };
    /** The user-wide prompt, `prompt.md` in lightcode's store (an empty path without a store). */
    userPrompt: { path: string; length: number };
    config: {
      path: string;
      present: boolean;
      notice: string;
      project: { plugins: unknown; columns: unknown; permissions: unknown };
      user: { plugins: unknown; columns: unknown; permissions: unknown };
      /** The project's over the user's; `permissions` as the agent gets them, `notice` what was left out of them ("" for nothing). */
      effective: { plugins: unknown; columns: unknown; permissions: { allow: string[]; ask: string[]; deny: string[] }; notice: string };
    };
    tools: string[];
  }

  /** A part of a message the agent reads: text, an image, the assistant's thinking or a call. */
  interface AgentTextPart {
    type: "text";
    text: string;
  }

  interface AgentImagePart {
    type: "image";
    data: string;
    mimeType: string;
  }

  interface AgentThinkingPart {
    type: "thinking";
    thinking: string;
    thinkingSignature?: string;
  }

  interface AgentToolCallPart {
    type: "toolCall";
    id: string;
    name: string;
    arguments: unknown;
  }

  type AgentMessagePart = AgentTextPart | AgentImagePart | AgentThinkingPart | AgentToolCallPart;

  /** One message in the agent's shape, as the context event and a handler's answer hold it. */
  interface AgentMessage {
    role: "user" | "assistant" | "toolResult";
    content?: AgentMessagePart[] | string;
    toolCallId?: string;
    toolName?: string;
    isError?: boolean;
  }

  /** The turn's abort: it fires once, and its listeners hear it. */
  interface AgentSignal {
    aborted: boolean;
    addEventListener(name: string, listener: (event: unknown) => void): void;
    removeEventListener(name: string, listener: (event: unknown) => void): void;
  }

  /** A session's entries as the agent keeps them. */
  interface AgentSessionManager {
    getSessionId(): string;
    getSessionFile(): string | undefined;
    getCwd(): string;
    getSessionName(): string | undefined;
    getLeafId(): string;
    getHeader(): unknown;
    getEntries(): unknown[];
    getBranch(): unknown[];
    getEntry(id: string): unknown;
  }

  /** The dialog and status calls a plugin's handlers have when the client takes them. */
  interface AgentUi {
    select(title: string, options: string[], opts?: { timeout?: number; signal?: AgentSignal }): Promise<string | undefined>;
    input(title: string, placeholder?: string, opts?: { timeout?: number; signal?: AgentSignal }): Promise<string | undefined>;
    editor(title: string, prefill?: string): Promise<string | undefined>;
    confirm(title: string, message?: string, opts?: { timeout?: number; signal?: AgentSignal }): Promise<boolean>;
    notify(message: string, type?: string): void;
    setStatus(key: string, text?: string | null): void;
    setWidget(key: string, content?: string[] | (() => string[]), options?: string | { placement?: string }): void;
    setTitle(title: string): void;
    setEditorText(text: string): void;
    pasteToEditor(text: string): void;
    /** "" always: the client's composer is not read (as in pi's RPC mode). */
    getEditorText(): string;
  }

  /** What a handler gets besides its event: the folder and mode, the model, the turn's abort, the session and the UI. */
  interface AgentContext {
    cwd: string;
    mode: string;
    sessionManager: AgentSessionManager;
    hasUI: boolean;
    model: { provider: string; id: string } | null;
    signal: AgentSignal;
    abort(): void;
    isIdle(): boolean;
    getContextUsage(): { tokens: number; contextWindow: number; percent: number | null };
    getSystemPrompt(): string;
    ui: AgentUi;
  }

  /** A session's start, after the files loaded. */
  interface SessionStartEvent {
    type: "session_start";
    reason: string;
  }

  /** A turn is about to start: the prompt, its images and the system prompt. */
  interface BeforeAgentStartEvent {
    type: "before_agent_start";
    prompt: string;
    images: unknown[];
    systemPrompt: string;
  }

  /** What a before_agent_start handler may answer: a system prompt and a message for the turn. */
  interface BeforeAgentStartAnswer {
    systemPrompt?: string;
    message?: AgentMessage;
  }

  /** The messages one request sends. */
  interface ContextEvent {
    type: "context";
    messages: AgentMessage[];
  }

  /** What a context handler may answer: the messages to send instead. */
  interface ContextAnswer {
    messages?: AgentMessage[];
  }

  /** A tool call by the light agent's own tool name and input. */
  interface ToolCallEvent {
    type: "tool_call";
    toolCallId: string;
    toolName: string;
    input: Record<string, unknown>;
  }

  /** What a tool_call handler may answer: block the call, with why. The input it left in the event is the call's input. */
  interface ToolCallAnswer {
    block?: boolean;
    reason?: string;
  }

  /** A tool call's result, with the input it ran with. */
  interface ToolResultEvent {
    type: "tool_result";
    toolCallId: string;
    toolName: string;
    input: Record<string, unknown>;
    content: AgentMessagePart[];
    details: unknown;
    isError: boolean;
  }

  /** What a tool_result handler may answer: the content, details and error flag to keep instead. */
  interface ToolResultAnswer {
    content?: AgentMessagePart[];
    details?: unknown;
    isError?: boolean;
  }

  /** A turn begins, after before_agent_start. */
  interface AgentStartEvent {
    type: "agent_start";
  }

  /** A turn's requests are done, with the messages it added. */
  interface AgentEndEvent {
    type: "agent_end";
    messages: AgentMessage[];
  }

  /** The prompt is answered; aborted when its turn was cancelled. */
  interface AgentSettledEvent {
    type: "agent_settled";
    aborted: boolean;
  }

  /** One request of the loop is about to start. */
  interface TurnStartEvent {
    type: "turn_start";
    turnIndex: number;
    timestamp: number;
  }

  /** A request's tool batch is done: its assistant message and the tool results. */
  interface TurnEndEvent {
    type: "turn_end";
    turnIndex: number;
    message: AgentMessage;
    toolResults: AgentMessage[];
  }

  /** A prompt arrives, from the client or a plugin's sendUserMessage. */
  interface InputEvent {
    type: "input";
    text: string;
    images: AgentImagePart[];
    source: "client" | "plugin";
  }

  /** What an input handler may answer: go on, replace the message, or answer it without a turn; a transform feeds the next handler. */
  interface InputAnswer {
    action?: "continue" | "transform" | "handled";
    text?: string;
    images?: AgentImagePart[];
  }

  /** The model option changed, from the client's set_config_option or a plugin's setModel. */
  interface ModelSelectEvent {
    type: "model_select";
    model: string;
    previousModel: string;
    source: "set" | "plugin";
  }

  /** The thinking level changed. */
  interface ThinkingLevelSelectEvent {
    type: "thinking_level_select";
    level: string;
    previousLevel: string;
  }

  /** A compaction is about to happen. */
  interface SessionBeforeCompactEvent {
    type: "session_before_compact";
    reason: "manual" | "threshold";
    customInstructions: string;
  }

  /** What a session_before_compact handler may answer: skip it, or give the summary instead of asking the model. */
  interface SessionBeforeCompactAnswer {
    cancel?: boolean;
    compaction?: { summary: string };
  }

  /** A compaction happened, its summary from a plugin or the model. */
  interface SessionCompactEvent {
    type: "session_compact";
    summary: string;
    fromPlugin: boolean;
  }

  /** A session/fork is about to happen: `side` for a side question's fork (it changes no file), `fork` for one the user asked for. */
  interface SessionBeforeForkEvent {
    type: "session_before_fork";
    reason: "side" | "fork";
  }

  /** What a session_before_fork handler may answer: refuse the fork. */
  interface SessionBeforeForkAnswer {
    cancel?: boolean;
  }

  /** A live session ends, for the daemon or a reload. */
  interface SessionShutdownEvent {
    type: "session_shutdown";
    reason: "quit" | "reload";
  }

  /** A tool a plugin offers the model. */
  interface AgentToolDef {
    name: string;
    label?: string;
    description?: string;
    parameters?: unknown;
    /** Runs a call; `onUpdate` is pi's progress callback, a no-op here (a call's progress does not reach the client yet). */
    execute(toolCallId: string, params: Record<string, unknown>, signal: AgentSignal, onUpdate: () => void, ctx: AgentContext): AgentToolResult | Promise<AgentToolResult>;
  }

  /** What a tool's execute answers. */
  interface AgentToolResult {
    content?: AgentMessagePart[];
    details?: unknown;
    isError?: boolean;
  }

  /** A command a plugin adds to the agent's. */
  interface AgentCommandDef {
    description?: string;
    handler(args: string, ctx: AgentContext): void | Promise<void>;
  }

  /** What exec ran and answered. */
  interface ExecResult {
    stdout: string;
    stderr: string;
    code: number;
    killed: boolean;
    truncated: boolean;
  }

  /** The messages between a plugin's agent part and its app part, over ACP's `_lightcode/plugin`. */
  interface AgentAppLink {
    /** Send `type` and `data` to the plugin's app part (nothing when the client did not say it takes them). */
    send(type: string, data?: unknown): void;
    /** A message of `type` from the plugin's app part; answers a function that stops the listening. */
    on(type: string, handler: (data: unknown) => void): () => void;
  }

  /** The agent part: the light agent daemon's loop, its handlers, tools and commands, its session and processes. */
  interface AgentApi {
    on(event: "session_start", handler: (event: SessionStartEvent, ctx: AgentContext) => void | Promise<void>): void;
    on(event: "before_agent_start", handler: (event: BeforeAgentStartEvent, ctx: AgentContext) => BeforeAgentStartAnswer | void | Promise<BeforeAgentStartAnswer | void>): void;
    on(event: "context", handler: (event: ContextEvent, ctx: AgentContext) => ContextAnswer | void | Promise<ContextAnswer | void>): void;
    on(event: "tool_call", handler: (event: ToolCallEvent, ctx: AgentContext) => ToolCallAnswer | void | Promise<ToolCallAnswer | void>): void;
    on(event: "tool_result", handler: (event: ToolResultEvent, ctx: AgentContext) => ToolResultAnswer | void | Promise<ToolResultAnswer | void>): void;
    on(event: "agent_start", handler: (event: AgentStartEvent, ctx: AgentContext) => void | Promise<void>): void;
    on(event: "agent_end", handler: (event: AgentEndEvent, ctx: AgentContext) => void | Promise<void>): void;
    on(event: "agent_settled", handler: (event: AgentSettledEvent, ctx: AgentContext) => void | Promise<void>): void;
    on(event: "turn_start", handler: (event: TurnStartEvent, ctx: AgentContext) => void | Promise<void>): void;
    on(event: "turn_end", handler: (event: TurnEndEvent, ctx: AgentContext) => void | Promise<void>): void;
    on(event: "input", handler: (event: InputEvent, ctx: AgentContext) => InputAnswer | void | Promise<InputAnswer | void>): void;
    on(event: "model_select", handler: (event: ModelSelectEvent, ctx: AgentContext) => void | Promise<void>): void;
    on(event: "thinking_level_select", handler: (event: ThinkingLevelSelectEvent, ctx: AgentContext) => void | Promise<void>): void;
    on(event: "session_before_compact", handler: (event: SessionBeforeCompactEvent, ctx: AgentContext) => SessionBeforeCompactAnswer | void | Promise<SessionBeforeCompactAnswer | void>): void;
    on(event: "session_compact", handler: (event: SessionCompactEvent, ctx: AgentContext) => void | Promise<void>): void;
    on(event: "session_before_fork", handler: (event: SessionBeforeForkEvent, ctx: AgentContext) => SessionBeforeForkAnswer | void | Promise<SessionBeforeForkAnswer | void>): void;
    on(event: "session_shutdown", handler: (event: SessionShutdownEvent, ctx: AgentContext) => void | Promise<void>): void;
    registerTool(def: AgentToolDef): void;
    registerCommand(name: string, def: AgentCommandDef): void;
    appendEntry(customType: string, data?: unknown): void;
    sendUserMessage(content: string | AgentMessagePart[], options?: { deliverAs?: "steer" | "followUp" }): void;
    sendMessage(message: { customType?: string; content?: string | AgentMessagePart[]; display?: boolean; details?: unknown }, options?: { deliverAs?: "steer" | "followUp" | "nextTurn"; triggerTurn?: boolean }): void;
    setSessionName(name: string): void;
    getSessionName(): string | undefined;
    settings(): Record<string, unknown>;
    exec(command: string, args?: string[], options?: { signal?: AgentSignal; timeout?: number; cwd?: string }): Promise<ExecResult>;
    /** Every tool the session has, with the source it came from. */
    getAllTools(): AgentToolInfo[];
    /** The names of the tools offered to the model now. */
    getActiveTools(): string[];
    /** Offer only these tools from the next request on; unknown names are left out. */
    setActiveTools(names: string[]): void;
    /** The session's model, a value its model option names; false when no model is that value. */
    setModel(value: string): Promise<boolean>;
    /** The session's effort, as its effort option names it ("" when the model takes none). */
    getThinkingLevel(): string;
    /** The session's effort; false when the model does not take it. */
    setThinkingLevel(level: string): Promise<boolean>;
    /** The messages between this plugin's agent part and its app part. */
    app: AgentAppLink;
    /** The channels the plugins of this session's instance share. */
    events: AgentEvents;
    /** Reload every plugin of the session's folder and trust, as `/reload` does. */
    reload(): Promise<boolean>;
  }

  /** A tool of the session: its name, what it does, its input schema and where it came from. */
  interface AgentToolInfo {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
    source: "builtin" | "mcp" | "plugin";
  }

  /** The channels between the plugins of one session: a handler per channel, called in the engine as the event is emitted. */
  interface AgentEvents {
    /** Answer a function that removes the handler. */
    on(channel: string, handler: (data: unknown) => void): () => void;
    emit(channel: string, data?: unknown): void;
  }

  interface Plugin {
    /** The name config.json and other plugins know it by; a plugin with the id of another replaces it. */
    id: string;
    /** Plugins that must be on for this one to start. */
    requires?: string[];
    /** Its section for a new config.json (true when it has no settings). */
    defaults?(): unknown;
    /** The app's part: what it adds to lightcode. */
    activate?(api: Api): void;
    /** The light agent daemon runs this when the light agent is the agent; the app runs `activate`. */
    agent?(agent: AgentApi): void;
    deactivate?(): void;
  }

  /** Register a plugin. */
  function plugin(def: Plugin): void;
  const version: number;
  /** Drawing helpers: widths in terminal cells (wide characters two, combining marks none), clipping with "…", padding, short times. */
  /** The colors the core draws with, by what they mean (theme.ts), and its spinner. */
  const theme: {
    /** Text that steps back. */
    dim: string;
    /** Done and added; failed and removed; running, asking or changed. */
    ok: string;
    bad: string;
    warn: string;
    /** The agent's own work: thinking, a subagent, a commit of this session. */
    think: string;
    /** What can be followed or is shown: a link, the shown tab. */
    link: string;
    code: string;
    /** The user's message. */
    prompt: string;
    /** A selected row; a row whose change the code column shows; a file that changed a moment ago. */
    selected: string;
    shown: string;
    fresh: string;
    /** The status band's background. */
    band: string;
    /** A meter's track, behind its full and empty cells. */
    track: string;
    /** A select's field carets: its list closed and open. */
    selectClosed: string;
    selectOpen: string;
    /** A file's git mark's color: M, A, U, D, R, !, and • for a folder holding changes. */
    marks: Record<string, string>;
    frames: readonly string[];
    /** The time between two frames of a spinner or a running clock, in ms. */
    tick: number;
    /** The spinner's frame at `now` (ms), one per tick. */
    spinner(now: number): string;
  };
  const util: {
    width(text: string): number;
    runsWidth(runs: Run[]): number;
    clip(text: string, cells: number): string;
    clipRuns(runs: Run[], cells: number): Run[];
    /** `runs` padded with spaces to `cells` (in place), answered. */
    pad(runs: Run[], cells: number): Run[];
    /** "12s", "3m", "2h20m", "25d". */
    age(ms: number): string;
    /** "45s", "12m", "1h5m". */
    elapsed(ms: number): string;
    /** "950", "12k", "1.2M". */
    tokens(n: number): string;
    /** A bar of `cells` cells for `fraction` (0 to 1). `style` "segments" (the default) fills `Math.round(fraction * cells)` cells with `▰` and the rest with `▱` in `empty` (the theme's `dim` by default), no background; "smooth" draws full cells, one eighth-cell partial and the rest spaces, on `track` (the theme's `track` by default). */
    meter(fraction: number, cells: number, fg: string, opts?: { style?: "segments" | "smooth"; track?: string; empty?: string }): Run[];
    /** A segmented toggle: each label between spaces, separated by "│", the active one bold on `bg` (the theme's `selected`) in `fg` (the theme's `link`), the others dim. */
    segmented(labels: string[], active: number, opts?: { fg?: string; bg?: string }): Run[];
    /** The segment of `segmented(labels, …)` at cell `x`, or -1 (a separator is no segment). */
    segmentAt(labels: string[], x: number): number;
    /** The grapheme clusters of `text`, as the composer's caret counts them. */
    graphemes(text: string): string[];
    /** `v` when it is a string, else "". */
    str(v: unknown): string;
    /** `v` when it is a finite number, else `fallback` (0 by default). */
    num(v: unknown, fallback?: number): number;
    /** `v` when it is an array, else []. */
    list(v: unknown): unknown[];
    /** The strings in `v` (each via String), else []. */
    strs(v: unknown): string[];
    /** `v` when it is a plain object, else null. */
    obj(v: unknown): Record<string, unknown> | null;
    /** `text` parsed as JSON, or null. */
    parse(text: string): unknown;
    /** `text` quoted for sh. */
    quote(text: string): string;
    /** `text` split at spaces into lines of at most `cells` cells (a longer word is clipped). */
    wrap(text: string, cells: number): string[];
    /** `f`, run at most once per `ms` (the first call goes at once). */
    throttle(f: (...args: unknown[]) => void, ms: number): (...args: unknown[]) => void;
  };
}
