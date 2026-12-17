// The session as the host holds it: the conversation with the agent (another folder opens with a
// conversation of its own), the agents plugins brought and the one talked to, whether the folder
// is trusted (the agent works there and its project folder runs), the store, the folder's session records
// (a light model over .lightcode/sessions.jsonl, followed live) and the title writer, the
// folder's message history, the project folder and the user's config parts the folder's is
// merged over. The agent chosen and the trust are signals; the hooks announce the conversation's
// changes to plugins. One of light's controllers, as the app's state is.
import { join } from "node:path";
import { computed, signal } from "@lightstart/light/native/tui";
import type { Signal } from "@lightstart/light/native/tui";
import { Controller } from "@lightstart/light/controller/class.ts";
import { Agent } from "../conversation/agent.ts";
import { agentId } from "../conversation/agent-id.ts";
import { activityOf, stepOf } from "../conversation/activity.ts";
import { Conversation } from "../conversation/conversation.ts";
import { event } from "@lightstart/light/signals";
import { realPath } from "@lightstart/lib/fs.ts";
import { ProjectFolder, mergePermissions, PermissionRules } from "../services/project-folder.ts";
import { PromptHistory } from "../conversation/history.ts";
import { Journal, TurnDigest } from "../conversation/journal.ts";
import { CommitSource, NoCommitSource } from "../conversation/commits.ts";
import { Records } from "../services/records.ts";
import { SessionRecords } from "../services/sessions.ts";
import { Store } from "../services/store.ts";
import { agentRefusal } from "../services/default-agent.ts";
import { ControlServer, HubRegistrar } from "../hub/control.ts";
import { LiveLightcode } from "../hub/protocol.ts";
import { Titler } from "../agent/titles.ts";
import { SessionText, Summarizer, TurnText } from "../agent/summaries.ts";
import { ProviderCompleter } from "../services/completer.ts";
import { current } from "../current.ts";
import type { McpTool } from "../agent/mcp.ts";
import type { SessionsRow, SkillsRow } from "../services/rows.ts";
import type { FolderController } from "@lightstart/workspace/folder.ts";
import { replayHook, type NamedHook } from "./hooks.ts";
import { handOff } from "./handoff.ts";

/** What the project folder gives the agent: the permission rules, the user's prompt, the project's prompt and the trust. */
export class ProjectBrief {
  readonly rules: string;
  readonly userPrompt: string;
  readonly prompt: string;
  readonly trusted: boolean;

  constructor(rules: string, userPrompt: string, prompt: string, trusted: boolean) {
    this.rules = rules;
    this.userPrompt = userPrompt;
    this.prompt = prompt;
    this.trusted = trusted;
  }

  /** Whether `other` gives the agent the same. */
  same(other: ProjectBrief): boolean {
    return this.rules === other.rules && this.userPrompt === other.userPrompt && this.prompt === other.prompt && this.trusted === other.trusted;
  }
}

export class SessionController extends Controller {
  /** The conversation open: another folder opens with one of its own. */
  readonly current: Signal<Conversation>;
  /** What follows the whole conversation: the one current with its revision (a new array when either moves). */
  readonly conversationState = computed(() => {
    const c = this.current.value;
    return [c, c.revision.value];
  });
  /** The project folder, `.lightcode/` in the folder. */
  projectFolder: ProjectFolder;
  /** Whether the user trusts the folder: the agent works here and the folder's project folder runs. True without a store; else as the store remembers, until /trust. */
  readonly trusted = signal(true);
  /** The agent the conversation talks to ("claude": Claude Code, the core's). */
  readonly agentId = signal("claude");
  /** The agents plugins brought. */
  readonly agents: Agent[] = [];
  /** lightcode's store (null with --ephemeral) and the title writer, shared by every conversation. */
  store: Store | null = null;
  /** The folder's session records (null before a store or the memory one is made). */
  records: SessionRecords | null = null;
  /** The folder's session rows, newest first (the records write them as they land). */
  readonly sessionRows = signal<readonly SessionsRow[]>([]);
  /** The folder's skill run rows (the records write them as they land). */
  readonly skillRows = signal<readonly SkillsRow[]>([]);
  readonly titler = new Titler();
  /** The summaries of turns and of the session, written by the same cheap model as the titles. */
  readonly summarizer = new Summarizer();
  /** The app's one completer, over the light agent's providers; null in a test, a selftest or without a store. */
  completer: ProviderCompleter | null = null;
  /** The conversation's journal, once the store is given (null before). */
  journal: Journal | null = null;
  /** This lightcode's control endpoint (null before the app is composed) and its hub registration. */
  control: ControlServer | null = null;
  hub: HubRegistrar | null = null;
  /** The messages written in this folder (src/conversation/history.ts); this run's only without a store. */
  history = new PromptHistory("");
  /** Where the journal's commit events come from; the app sets its own source. */
  commits: CommitSource = new NoCommitSource();
  /** config.json's "plugins", "columns" and "permissions" as the user wrote them, for the project folder to be merged over. */
  userPlugins: unknown = null;
  userColumns: unknown = null;
  userPermissions: unknown = null;
  /** A request became open in the request panel: its id, category, name and a one-line summary. */
  readonly requestOpened = event<unknown>();
  /** A message is about to be sent to the agent (`conversation` not started yet for a new session). */
  readonly messageSending = event<unknown>();
  /** Moves when a turn ended (a plugin hears the `turnEnded` hook and reads `api.agent.lastTurn`). */
  readonly turnEnded = signal(0);
  /** The tools plugins offer the agents: one added, or its plugin gone. */
  readonly tools = signal<readonly McpTool[]>([]);
  /** What the project folder gives the agent (its rules, its prompt, its trust). */
  readonly projectBrief = signal(new ProjectBrief("", "", "", false));
  /** Where the records store lives ("" for this run's memory only: a test, or --ephemeral). */
  readonly recordsRoot: string;
  /** The harness names the folder's project by its path, not its repository (src/services/projects.ts). */
  pathProjects = false;
  /** The harness this start runs (coding, assistant, jobs), set by the app before the plugins start. */
  harness = "coding";
  /** Called with a line worth logging. */
  onNote: ((text: string) => void) | null = null;
  /** Called once this session has been handed from one agent to another (from, to): what the next agent is given to continue. */
  onHandoff: ((from: string, to: string) => void) | null = null;

  constructor(conversation: Conversation, folder: string, recordsRoot = "") {
    super("session");
    this.current = signal(conversation);
    this.recordsRoot = recordsRoot;
    this.projectFolder = new ProjectFolder(folder);
    this.projectFolder.userPromptPath = this.userPromptPath();
    this.wire(conversation);
    this.onHandoff = (from: string, to: string) => handOff(this, from, to);
  }

  /** The conversation open. */
  get conversation(): Conversation {
    return this.current.value;
  }

  /** The user-wide prompt, `prompt.md` in the store's root ("" without a store). */
  private userPromptPath(): string {
    return this.store !== null ? join(this.store.root, "prompt.md") : "";
  }

  private wire(c: Conversation): void {
    c.store = this.records;
    c.onNote = (text: string) => this.note(text);
  }

  /** The journal asks the summarizer for a turn or a session, and its answer becomes the journal's summary. A test turns the summarizer on with a fake; the real app reads config.json's setting. */
  private wireSummaries(journal: Journal): void {
    const summarizer = this.summarizer;
    summarizer.completer = this.completer;
    // A test or a selftest never starts a real model for this; a test turns it on with a fake.
    summarizer.enabled = current.run.real && current.run.selftest.length === 0;
    summarizer.allowed = this.store !== null;
    summarizer.onNote = (text: string) => this.note(text);
    summarizer.onSummary = (scope: string, text: string) => {
      const j = this.journal;
      if (j !== null) j.summary(scope, text);
    };
    journal.onTurnSummary = (digest: TurnDigest) => {
      const input = new TurnText();
      input.prompt = digest.prompt;
      input.reply = digest.reply;
      for (const file of digest.files) input.files.push(file);
      for (const note of digest.notes) input.notes.push(note);
      summarizer.requestTurn(input);
    };
    journal.onSessionSummary = (title: string, previous: string, turns: TurnDigest[]) => {
      const input = new SessionText();
      input.title = title;
      input.previous = previous;
      for (const digest of turns) {
        const turn = new TurnText();
        turn.prompt = digest.prompt;
        turn.reply = digest.reply;
        for (const file of digest.files) turn.files.push(file);
        for (const note of digest.notes) turn.notes.push(note);
        input.turns.push(turn);
      }
      summarizer.requestSession(input);
    };
  }

  /** Give the session its store (the entry does, before the first conversation starts); `folder` is the one open. */
  async useStore(store: Store | null, folder: string = this.conversation.folder): Promise<void> {
    this.store = store;
    // A test or a selftest never reaches a provider: its completer is null (a test that wants titles
    // or summaries sets a fake on the titler and the summarizer itself).
    this.completer = store !== null && current.run.real && current.run.selftest.length === 0 ? new ProviderCompleter(store.root, store.configPath) : null;
    // The titler keeps a fake a test gave it; the app's titler takes each store's completer.
    if (this.completer !== null) this.titler.completer = this.completer;
    this.projectFolder.userPromptPath = this.userPromptPath();
    this.setTrusted(store === null || store.trusted(folder));
    let historyDir = "";
    // An empty root is this run's memory: nothing is written, and the journal follows the same path.
    // Without a store (--ephemeral) the records are this run's memory too.
    const records = new Records(store !== null ? this.recordsRoot : "");
    records.onNote = (text: string) => this.note(text);
    records.pathProjects = this.pathProjects;
    const record = records.project(folder);
    records.importFolder(folder, record);
    const kept = new SessionRecords(store, records, this.sessionRows, this.skillRows);
    kept.onNote = (text: string) => this.note(text);
    this.records = kept;
    await kept.open(folder);
    this.conversation.store = kept;
    if (store !== null && this.recordsRoot.length > 0) historyDir = records.historyPath(record.id);
    const realFolder = realPath(folder);
    const journal = new Journal(records, this.conversation, this.agentId.peek(), record.id, [realFolder], current.run.task);
    journal.meta.harness = this.harness;
    journal.commits = this.commits;
    this.journal = journal;
    const config = store !== null ? store.readConfig() : null;
    journal.summaries = config !== null ? config.summaries : "session";
    this.wireSummaries(journal);
    this.history = new PromptHistory(historyDir);
    // A fresh status that starts from the limits the store saw last.
    this.conversation.reset();
    // The folder it started in, by its real path.
    this.conversation.folders = [realFolder];
    journal.setFolders(this.conversation.folders);
  }

  /** Trust the folder from now on, or not: the project folder follows. */
  setTrusted(on: boolean): void {
    this.trusted.value = on;
    this.projectFolder.trusted = on;
  }

  /** Note what the project folder gives the agent, kept only when some of it changed. */
  useProjectBrief(next: ProjectBrief): void {
    if (!next.same(this.projectBrief.peek())) this.projectBrief.value = next;
  }

  /**
   * Show session `id`, titled `title` (or as its record keeps it), through the agent it belongs
   * to: the one its record names, chosen first when it is another; the one chosen when the record
   * names none. Answers "" or why that agent could not be chosen (nothing resumed then).
   */
  resumeSession(id: string, title: string): string {
    const records = this.records;
    const meta = records !== null ? records.session(id, this.conversation.folder) : null;
    const owner = meta !== null ? agentId(meta.agent) : "";
    if (owner.length > 0 && owner !== this.conversation.agent.id()) {
      const why = this.useAgent(owner);
      if (why.length > 0) return why;
    }
    this.conversation.resume(id, title.length > 0 ? title : meta !== null ? meta.title : "");
    return "";
  }

  /** Add plugin `owner`'s agent; the conversation talks to it when it is the one chosen. */
  addAgent(owner: string, a: Agent): void {
    a.owner = owner;
    for (let i = this.agents.length - 1; i >= 0; i--) if (this.agents[i].id() === a.id()) this.agents.splice(i, 1);
    this.agents.push(a);
    if (a.id() === this.agentId.peek()) this.useAgent(a.id());
  }

  /** Talk to agent `id` from now on ("claude" for "", the default); "" or why not. Under the orchestrator profile only an ACP entry with a device may be chosen. */
  useAgent(id: string): string {
    const c = this.conversation;
    const want = id.length > 0 ? agentId(id) : "claude";
    if (this.store !== null) {
      const refusal = agentRefusal(this.store.configPath, want);
      if (refusal.length > 0) return refusal;
    }
    for (const a of this.agents)
      if (a.id() === want) {
        if (c.agent !== a) {
          c.agent.kill();
          a.attach(c);
          c.agent = a;
          c.info.modelHint = c.modelHintFor(c.modelName);
          c.refreshLimits();
        }
        this.agentId.value = want;
        if (c.journal !== null) c.journal.useAgent(want);
        c.changed();
        return "";
      }
    const known = this.agents.map((a: Agent) => a.id());
    return "no agent named " + want + (known.length > 0 ? " (there are " + known.join(", ") + ")" : " (no plugin brings one)");
  }

  /**
   * Hand this lightcode session to agent `id` ("claude" for "") with its history kept: the old
   * agent's session joins the record's `held`, the chat stays, and the new agent starts an agent
   * session of its own; "" or why not.
   */
  handoff(id: string): string {
    const c = this.conversation;
    const want = id.length > 0 ? agentId(id) : "claude";
    if (this.store !== null) {
      const refusal = agentRefusal(this.store.configPath, want);
      if (refusal.length > 0) return refusal;
    }
    const from = this.agentId.peek();
    if (want === from) return "already talking to " + want;
    if (c.running) return "wait for the turn to end or stop it";
    for (const a of this.agents)
      if (a.id() === want) {
        if (c.journal !== null) c.journal.handOver(want);
        c.agent.kill();
        a.attach(c);
        c.agent = a;
        this.agentId.value = want;
        c.forgetAgentSession();
        c.info.modelHint = c.modelHintFor(c.modelName);
        c.refreshLimits();
        c.changed();
        const hook = this.onHandoff;
        if (hook !== null) hook(from, want);
        return "";
      }
    const known = this.agents.map((a: Agent) => a.id());
    return "no agent named " + want + (known.length > 0 ? " (there are " + known.join(", ") + ")" : " (no plugin brings one)");
  }

  /** Drop the agents plugin `owner` brought. */
  removeOwner(owner: string): void {
    for (let i = this.agents.length - 1; i >= 0; i--) if (this.agents[i].owner === owner) this.agents.splice(i, 1);
  }

  /** The session's status data (conversation/status-info.ts) brought up to what the conversation and the folder (on `branch`) say. */
  syncInfo(branch: string): void {
    const c = this.conversation;
    const m = c.model;
    const info = c.info;
    info.title = c.title;
    info.branch = branch;
    info.effort = m.effort.length > 0 ? m.effort : c.effort;
    info.queued = m.pending.length;
    info.activity = activityOf(m);
    const step = stepOf(m);
    info.activitySince = step !== null ? step.startedAt : 0;
    if (info.sessionId.length === 0) info.sessionId = c.sessionId;
    if (m.permissionMode.length > 0) info.mode = m.permissionMode;
  }

  /** What this lightcode tells the hub, before ControlServer adds its pid, port and token. */
  live(): LiveLightcode {
    const l = new LiveLightcode();
    const c = this.conversation;
    l.folder = realPath(c.folder);
    l.agent = this.agentId.peek();
    l.harness = this.harness;
    l.session = c.sessionId;
    l.title = c.title;
    l.assistant = current.run.assistant;
    const j = this.journal;
    if (j !== null) {
      l.project = j.meta.project;
      l.agent = j.meta.agent.length > 0 ? j.meta.agent : l.agent;
      l.session = j.meta.agentSession.length > 0 ? j.meta.agentSession : l.session;
      l.state = j.meta.state;
      l.task = j.meta.task;
      l.turns = j.meta.turns;
      l.outcome = j.meta.outcome;
      if (l.title.length === 0) l.title = j.meta.title;
    }
    return l;
  }

  /** Why the agent cannot work here ("" when it can): the folder is not trusted. */
  untrusted(): string {
    return this.trusted.peek() ? "" : "this folder is not trusted: /trust lets " + this.conversation.agent.name() + " work here";
  }

  /** The tool permission rules in force: the user's with the trusted project's ask and deny rules added. */
  permissions(): PermissionRules {
    return mergePermissions(this.userPermissions, this.projectFolder.config().permissions);
  }

  /** Keep a message the user wrote in `folder`, for the composer's ↑ (the project's .lightcode/ ignores itself first). */
  remember(text: string, folder: string): void {
    const store = this.store;
    if (store !== null) store.ignoreIn(folder, true);
    this.history.add(text, this.conversation.sessionId, Date.now());
  }

  /** Load the file list and git status, then announce the conversation (the screen's first fill). */
  async load(folder: FolderController, hooks: NamedHook[]): Promise<void> {
    // A .lightcode/ from before it ignored itself would show among the changes.
    const store = this.store;
    if (store !== null) store.ignoreIn(folder.workspace.folder, false);
    await folder.load();
    replayHook(hooks, "conversationChanged");
  }

  private note(text: string): void {
    const fn = this.onNote;
    if (fn !== null) fn(text);
  }
}
