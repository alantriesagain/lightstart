// --attach <key or pid>: a raw terminal client for a session the hub runs (ASSISTANT.md, The hub).
// It finds the hub through its state file, opens the child's terminal stream at this terminal's size,
// copies what comes to stdout and what is typed to the child, sends its resizes, and leaves on Ctrl+]
// or when the child exits. On the way out it restores the terminal modes the renderer turns on.
import { request } from "node:http";
import { ALT_SCREEN_OFF, CURSOR_SHOW, FOCUS_OFF, MOUSE_OFF, PASTE_OFF } from "@lightstart/light/native/tui/ansi.ts";
import { hubAnswers, readHubState } from "../hub/control.ts";
import { HubState } from "../hub/protocol.ts";
import { identity } from "../identity.ts";
import { Store } from "../services/store.ts";

const DETACH = 0x1d;

export const USAGE = "usage: " + identity.name + " --attach <key or pid>";
export const NO_HUB = "no hub is running: start one with " + identity.name + " --hub";

/** The sequences that undo the modes the renderer turns on. */
export const RESTORE = FOCUS_OFF + MOUSE_OFF + PASTE_OFF + CURSOR_SHOW + ALT_SCREEN_OFF;

/** The target after `--attach`, or the first argument that is not a flag. */
export const attachTarget = (argv: readonly string[]): string => {
  const at = argv.indexOf("--attach");
  if (at >= 0) return at + 1 < argv.length ? argv[at + 1] : "";
  for (const a of argv) if (!a.startsWith("-")) return a;
  return "";
};

/** A chunk of keys split at Ctrl+], which is not forwarded. */
export class DetachSplit {
  readonly before: Buffer;
  readonly detach: boolean;

  constructor(before: Buffer, detach: boolean) {
    this.before = before;
    this.detach = detach;
  }
}

export const splitDetach = (chunk: Buffer): DetachSplit => {
  for (let i = 0; i < chunk.length; i++) if (chunk[i] === DETACH) return new DetachSplit(chunk.subarray(0, i), true);
  return new DetachSplit(chunk, false);
};

/** What the client writes the child's output to. */
export interface AttachOutput {
  write(text: string): unknown;
}

/** The calls to the hub's child, small so they can move to HubClient later. */
export class AttachClient {
  readonly state: HubState;
  readonly target: string;
  readonly output: AttachOutput;
  private request: ReturnType<typeof request> | null = null;

  constructor(state: HubState, target: string, output: AttachOutput) {
    this.state = state;
    this.target = target;
    this.output = output;
  }

  /** Open the child's terminal stream at `cols` x `rows`; true when it ended, false when it failed. */
  open(cols: number, rows: number): Promise<boolean> {
    return new Promise((resolve) => {
      const path = "/api/attach?target=" + encodeURIComponent(this.target) + "&cols=" + String(cols) + "&rows=" + String(rows);
      const req = request(
        { host: "127.0.0.1", port: this.state.port, path, method: "GET", headers: { authorization: "Bearer " + this.state.token } },
        (res) => {
          if (res.statusCode !== 200) {
            res.resume();
            resolve(false);
            return;
          }
          res.on("data", (chunk: Buffer) => this.output.write(chunk.toString("utf8")));
          res.on("end", () => resolve(true));
          res.on("error", () => resolve(false));
        },
      );
      this.request = req;
      req.on("error", () => resolve(false));
      req.end();
    });
  }

  /** One read from the terminal: send the bytes before Ctrl+] and answer whether it detached. */
  async handleInput(chunk: Buffer): Promise<boolean> {
    const split = splitDetach(chunk);
    if (split.before.length > 0) {
      const body: unknown = { target: this.target, data: split.before.toString("utf8") };
      await this.post("/api/input", body);
    }
    return split.detach;
  }

  /** Tell the hub the terminal is now `cols` x `rows`. */
  async resize(cols: number, rows: number): Promise<void> {
    const body: unknown = { target: this.target, cols, rows };
    await this.post("/api/resize", body);
  }

  /** Stop the stream. */
  close(): void {
    const req = this.request;
    this.request = null;
    if (req !== null) req.destroy();
  }

  private async post(path: string, body: unknown): Promise<void> {
    try {
      await fetch("http://127.0.0.1:" + String(this.state.port) + path, {
        method: "POST",
        headers: { authorization: "Bearer " + this.state.token, "content-type": "application/json" },
        body: JSON.stringify(body),
      });
    } catch {
      // A hub gone mid-attach: the stream ends and the client leaves.
    }
  }
}

/** The terminal the client drives; the real one is process.stdin and process.stdout. */
export interface AttachTerminal {
  input: {
    isTTY?: boolean;
    setRawMode?(on: boolean): void;
    on(event: "data", listener: (chunk: Buffer) => void): unknown;
    removeListener(event: "data", listener: (chunk: Buffer) => void): unknown;
    resume(): void;
  };
  output: AttachOutput;
  cols: number;
  rows: number;
}

/** The client over `terminal` until Ctrl+] or the stream ends; the reason it left and its exit code. */
export class AttachRun {
  readonly reason: string;

  constructor(reason: string) {
    this.reason = reason;
  }

  static async run(state: HubState, target: string, terminal: AttachTerminal): Promise<AttachRun> {
    const client = new AttachClient(state, target, terminal.output);
    const input = terminal.input;
    let reason = "";
    let finish: (why: string) => void = () => {};
    const done = new Promise<void>((resolve) => {
      finish = (why: string): void => {
        if (reason.length > 0) return;
        reason = why;
        resolve();
      };
    });
    const onData = (chunk: Buffer): void => {
      void client.handleInput(chunk).then((detach: boolean) => {
        if (detach) finish("detached");
      });
    };
    const onResize = (): void => {
      void client.resize(terminal.cols, terminal.rows);
    };
    input.on("data", onData);
    process.on("SIGWINCH", onResize);
    if (input.isTTY === true && typeof input.setRawMode === "function") input.setRawMode(true);
    input.resume();
    void client.open(terminal.cols, terminal.rows).then(() => finish("ended"));
    await done;
    client.close();
    input.removeListener("data", onData);
    process.removeListener("SIGWINCH", onResize);
    if (input.isTTY === true && typeof input.setRawMode === "function") input.setRawMode(false);
    terminal.output.write(RESTORE);
    terminal.output.write(
      reason === "detached" ? "Detached from " + target + ". Attach again with " + identity.name + " --attach " + target + ".\n" : "The session " + target + " ended.\n",
    );
    return new AttachRun(reason);
  }
}

export const main = async (argv: readonly string[]): Promise<number> => {
  const target = attachTarget(argv);
  if (target.length === 0) {
    process.stdout.write(USAGE + "\n");
    return 2;
  }
  const state = readHubState(Store.defaultRoot());
  if (state === null || !(await hubAnswers(state))) {
    process.stdout.write(NO_HUB + "\n");
    return 1;
  }
  const cols = process.stdout.columns ?? 80;
  const rows = process.stdout.rows ?? 24;
  const terminal: AttachTerminal = {
    input: process.stdin,
    output: { write: (text: string) => process.stdout.write(text) },
    cols,
    rows,
  };
  await AttachRun.run(state, target, terminal);
  return 0;
};
