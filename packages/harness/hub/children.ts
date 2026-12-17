// The lightcodes the hub starts (ASSISTANT.md, The hub, and the home UI): each in a pseudo-terminal
// of its own (`@lightstart/pty`), started as `lightcode --dir <folder> [--harness] [--agent]
// [--resume] [--prompt]`. One timer reads them all every 15 ms, keeps the latest output of each in a bounded
// tail (for diagnosis, never replayed, since an attaching client draws the whole screen afresh),
// hands each chunk to the clients attached to that child, and notices when a child exits: its
// clients' streams end, and its terminal is closed a few seconds later (kill if it still lives,
// wait for `exited()`, then `close()`, as the pty README says), while its HubChild record stays in
// the list with its exit status. A child is named by its pid as text, or by the session key it
// registered with the hub, which the hub's registry of live lightcodes turns into that pid.
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { Pty } from "@lightstart/pty";
import { trail } from "@lightstart/lib/log.ts";
import { DispatchAnswer, DispatchRequest, HubChild } from "./protocol.ts";

/** How often every child is read. */
const POLL_MS = 15;
/** How much of a child's output is kept for diagnosis. */
const TAIL_MAX = 65536;
/** How long a child's terminal stays open after it exits, so a late reader sees its end. */
const CLOSE_AFTER_MS = 3000;
/** How long a started child has to write its pid before the dispatch gives up. */
const PID_WAIT_MS = 1000;

const pause = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(() => {
      const depth = trail.enter("hub", "children dispatch wait");
      try {
        resolve();
      } finally {
        trail.leave(depth);
      }
    }, ms);
  });

/** A client reading one child's terminal. */
export class Attached {
  readonly onChunk: (text: string) => void;
  readonly onDone: () => void;
  /** Called once when the client leaves (`close()`), so its child can forget it. */
  onLeave: (() => void) | null = null;
  private closed = false;

  constructor(onChunk: (text: string) => void, onDone: () => void) {
    this.onChunk = onChunk;
    this.onDone = onDone;
  }

  send(text: string): void {
    if (this.closed) return;
    this.onChunk(text);
  }

  finish(): void {
    if (this.closed) return;
    this.closed = true;
    this.onDone();
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    const leave = this.onLeave;
    this.onLeave = null;
    if (leave !== null) leave();
  }
}

/** One child: its terminal, its record, the clients reading it and its latest output. */
class Child {
  readonly pid: number;
  readonly folder: string;
  readonly startedMs: number;
  readonly build: string;
  readonly pty: Pty;
  cols: number;
  rows: number;
  exited = false;
  exitCode = -1;
  exitedMs = 0;
  closed = false;
  tail = "";
  readonly clients: Attached[] = [];

  constructor(pid: number, folder: string, startedMs: number, pty: Pty, cols: number, rows: number, build: string) {
    this.pid = pid;
    this.folder = folder;
    this.startedMs = startedMs;
    this.pty = pty;
    this.cols = cols;
    this.rows = rows;
    this.build = build;
  }

  record(): HubChild {
    const c = new HubChild();
    c.pid = this.pid;
    c.folder = this.folder;
    c.startedMs = this.startedMs;
    c.exited = this.exited;
    c.exitCode = this.exitCode;
    c.attached = this.clients.length;
    c.build = this.build;
    return c;
  }
}

/** The children of one hub, started and read on one timer. */
export class HubChildren {
  /** The command a child is started as, before its flags (the lightcode binary, or a test's script). */
  private readonly command: string[];
  /** The pid a session key registered with the hub names, 0 when there is none. */
  private readonly pidOfKey: (key: string) => number;
  /** The hub's build that every child it starts records. */
  private readonly build: string;
  private readonly children = new Map<number, Child>();
  private timer: ReturnType<typeof setInterval> | null = null;
  /** Hears a line for the log. */
  onLog: ((line: string) => void) | null = null;

  constructor(command: string[], pidOfKey: (key: string) => number, build = "") {
    this.command = command;
    this.pidOfKey = pidOfKey;
    this.build = build;
  }

  private note(line: string): void {
    const fn = this.onLog;
    if (fn !== null) fn(line);
  }

  /** Start the one timer, unref'd so it never keeps the hub alive. */
  start(): void {
    if (this.timer !== null) return;
    const timer = setInterval(() => {
      const depth = trail.enter("hub", "children poll");
      try {
        this.poll();
      } finally {
        trail.leave(depth);
      }
    }, POLL_MS);
    timer.unref();
    this.timer = timer;
  }

  /**
   * Start a lightcode for `request` in a pty, its folder the request's, its environment the hub's
   * with a truecolor terminal. A child reports its pid through a small `sh` shim before it execs
   * the real command, since the pty binding names a terminal and not the process in it.
   */
  async dispatch(request: DispatchRequest): Promise<DispatchAnswer> {
    const answer = new DispatchAnswer();
    // The assistant opens in its own folder (--assistant makes it); its terminal starts in the home folder.
    const folder = request.assistant ? homedir() : request.folder;
    if (folder.length === 0 || !existsSync(folder) || !statSync(folder).isDirectory()) {
      answer.why = "no folder " + folder;
      return answer;
    }
    if (this.command.length === 0) {
      answer.why = "no child command";
      return answer;
    }
    const argv: string[] = [];
    for (const part of this.command) argv.push(part);
    if (request.assistant) argv.push("--assistant");
    else argv.push("--dir", folder);
    if (request.harness.length > 0) argv.push("--harness", request.harness);
    if (request.agent.length > 0) argv.push("--agent", request.agent);
    if (request.resume.length > 0) argv.push("--resume", request.resume);
    if (request.task.length > 0) argv.push("--task", request.task);
    if (request.prompt.length > 0) argv.push("--prompt", request.prompt);
    const env: string[] = [];
    for (const k of Object.keys(process.env)) {
      if (k === "TERM" || k === "COLORTERM" || k === "LIGHTCODE_PTY_PID") continue;
      const v = process.env[k];
      if (typeof v === "string") env.push(k + "=" + v);
    }
    env.push("TERM=xterm-256color");
    env.push("COLORTERM=truecolor");
    // A child runs inside home: its plugins may offer the sessions menu (plugins/home-sessions).
    env.push("LIGHTCODE_IN_HOME=1");
    const dir = mkdtempSync(join(tmpdir(), "lightcode-child-"));
    const pidFile = join(dir, "pid");
    env.push("LIGHTCODE_PTY_PID=" + pidFile);
    const shim = "echo $$ > \"$LIGHTCODE_PTY_PID\"; unset LIGHTCODE_PTY_PID; exec \"$@\"";
    const start: string[] = ["sh", "-c", shim, "sh"];
    for (const part of argv) start.push(part);
    const cols = request.cols > 0 ? request.cols : 160;
    const rows = request.rows > 0 ? request.rows : 48;
    const pty = Pty.start(start, { cwd: folder, env, cols, rows });
    if (pty === null) {
      rmSync(dir, { recursive: true, force: true });
      answer.why = "could not start in a pseudo-terminal";
      return answer;
    }
    let pid = 0;
    const until = Date.now() + PID_WAIT_MS;
    while (pid === 0 && Date.now() < until) {
      if (existsSync(pidFile)) {
        const n = Number(readFileSync(pidFile, "utf8").trim());
        if (Number.isInteger(n) && n > 0) pid = n;
      }
      if (pid === 0) await pause(5);
    }
    rmSync(dir, { recursive: true, force: true });
    if (pid === 0) {
      pty.kill(15);
      pty.close();
      answer.why = "the child did not report its pid";
      return answer;
    }
    const child = new Child(pid, folder, Date.now(), pty, cols, rows, this.build);
    this.children.set(pid, child);
    this.note("child " + String(pid) + " started in " + folder);
    answer.ok = true;
    answer.pid = pid;
    return answer;
  }

  /** The children, live and exited, oldest first. */
  list(): HubChild[] {
    const out: HubChild[] = [];
    this.children.forEach((c: Child) => out.push(c.record()));
    return out;
  }

  /** The child a target names: its pid as text, or a registered session key's pid. */
  private find(target: string): Child | null {
    if (target.length === 0) return null;
    let pid = 0;
    if (/^[0-9]+$/.test(target)) pid = Number(target);
    else pid = this.pidOfKey(target);
    if (pid <= 0) return null;
    const c = this.children.get(pid);
    return c === undefined ? null : c;
  }

  /**
   * Attach a client: size the child's terminal to `cols` x `rows` (one row less and back when that
   * is already its size, so it draws its whole screen), then send it each chunk until it exits.
   * Answers null when no child has that target.
   */
  attach(target: string, cols: number, rows: number, onChunk: (text: string) => void, onDone: () => void): Attached | null {
    const c = this.find(target);
    if (c === null) return null;
    if (!c.exited && cols > 0 && rows > 0) {
      if (c.cols === cols && c.rows === rows && rows > 1) {
        c.pty.resize(cols, rows - 1);
        c.pty.resize(cols, rows);
      } else {
        c.pty.resize(cols, rows);
      }
      c.cols = cols;
      c.rows = rows;
    }
    const client = new Attached(onChunk, onDone);
    client.onLeave = () => {
      const at = c.clients.indexOf(client);
      if (at >= 0) c.clients.splice(at, 1);
    };
    c.clients.push(client);
    return client;
  }

  /** Write keys or a paste to the child's terminal; false when no live child has that target. */
  input(target: string, data: string): boolean {
    const c = this.find(target);
    if (c === null || c.exited) return false;
    c.pty.write(data);
    return true;
  }

  /** Resize the child's terminal; false when no live child has that target. */
  resize(target: string, cols: number, rows: number): boolean {
    const c = this.find(target);
    if (c === null || c.exited || cols <= 0 || rows <= 0) return false;
    c.cols = cols;
    c.rows = rows;
    c.pty.resize(cols, rows);
    return true;
  }

  /** One look at every child: its output, its exit, and when to close its terminal. */
  private poll(): void {
    const now = Date.now();
    this.children.forEach((c: Child) => this.pollChild(c, now));
  }

  private pollChild(c: Child, now: number): void {
    if (!c.closed) {
      let text = c.pty.read();
      while (text.length > 0) {
        c.tail = (c.tail + text).slice(-TAIL_MAX);
        for (const client of c.clients) client.send(text);
        text = c.pty.read();
      }
    }
    if (!c.exited && c.pty.exited()) {
      c.exited = true;
      c.exitCode = c.pty.exitCode();
      c.exitedMs = now;
      this.note("child " + String(c.pid) + " exited with " + String(c.exitCode));
      const clients = c.clients.splice(0, c.clients.length);
      for (const client of clients) client.finish();
    }
    if (c.exited && c.clients.length > 0) {
      const clients = c.clients.splice(0, c.clients.length);
      for (const client of clients) client.finish();
    }
    if (c.exited && !c.closed && now - c.exitedMs >= CLOSE_AFTER_MS) {
      c.pty.close();
      c.closed = true;
    }
  }

  /**
   * Stop every child and the timer. A child is a lightcode session, resumable later (`--resume`),
   * so stopping the hub does not throw its work away: it is asked to end, and is reaped when it has.
   */
  stop(): void {
    const timer = this.timer;
    this.timer = null;
    if (timer !== null) clearInterval(timer);
    this.children.forEach((c: Child) => {
      const clients = c.clients.splice(0, c.clients.length);
      for (const client of clients) client.finish();
      if (c.closed) return;
      if (!c.exited) c.pty.kill(15);
      if (c.pty.exited()) {
        c.pty.close();
        c.closed = true;
      }
    });
  }
}
