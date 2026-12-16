// The conversation itself, agent-neutral (REMOTE.md, The transcript): it follows the live events the
// conversation applies and writes them to a session's transcript.jsonl through a JournalSink, one
// line per batch. Streaming text is folded into one event when its block closes. lightcode names the
// session before the first event, so the transcript is written from that first event. A reader
// rebuilds a ChatModel and StatusInfo from the lines without the agent.
import { listOf, num, parseJson, recordOf, str } from "@lightstart/lib/json.ts";
import { ChatModel } from "./model.ts";
import { StatusInfo } from "./status-info.ts";
import { applyEvents } from "./events.ts";
import { JournalSink } from "./journal-types.ts";

/** The streaming text and partial input of one block, until it closes. */
class Fold {
  readonly slot: string;
  readonly parent: string;
  readonly key: string;
  delta = "";
  partial = "";

  constructor(slot: string, parent: string, key: string) {
    this.slot = slot;
    this.parent = parent;
    this.key = key;
  }
}

/**
 * Writes a conversation's events to a session's transcript.jsonl, one line
 * `{"v":1,"at":<epoch ms>,"events":[...]}` per event. Text deltas are accumulated per block and
 * written once, when the block closes or the turn ends; a call's partial input is dropped when its
 * whole input follows. lightcode names the session before the first event, so every one is written.
 */
export class Transcript {
  private readonly sink: JournalSink;
  private agent: string;
  private id: string;
  /** The time an `at` event set, used for the lines written until the next one (0: write now). */
  private clock = 0;
  private readonly folds = new Map<string, Fold>();

  constructor(sink: JournalSink, agent: string, id = "") {
    this.sink = sink;
    this.agent = agent;
    this.id = id;
  }

  setAgent(agent: string): void {
    this.agent = agent;
  }

  /** The lightcode session the lines now go to. */
  setSession(id: string): void {
    this.id = id;
  }

  /** A new session (a reset, a resume or an agent change): the old session's open folds are written to it, then dropped. */
  reset(): void {
    this.flushAll();
    this.folds.clear();
    this.clock = 0;
  }

  /** One batch of raw event objects, as the agent's plugin sent them. */
  observe(events: unknown): void {
    for (const e of listOf(events)) this.handle(e);
  }

  private handle(e: unknown): void {
    const r = recordOf(e);
    if (r === null) return;
    const type = str(r["type"]);
    // The line's own `at` carries the time; it is not an event the model applies.
    if (type === "at") {
      const ms = num(r["ms"], 0);
      if (ms > 0) this.clock = ms;
      return;
    }
    // The process's state and the live status are not the conversation; replaying them is useless.
    if (type === "process" || type === "status") return;
    if (type === "session" || type === "turn" || type === "end" || type === "close" || type === "closeChildren") {
      this.flushAll();
      this.write(e);
      return;
    }
    if (type === "text") {
      const fold = this.fold(str(r["parent"]), str(r["key"]));
      // A delta is accumulated; a whole text (Claude Code's block, after its deltas) closes the fold.
      if (typeof r["delta"] === "string") {
        fold.delta += str(r["delta"]);
        return;
      }
      this.flushText(fold);
      this.write(e);
      return;
    }
    if (type === "partial") {
      const fold = this.fold(str(r["parent"]), str(r["key"]));
      fold.partial += str(r["json"]);
      return;
    }
    if (type === "input") {
      const fold = this.fold(str(r["parent"]), str(r["key"]));
      // The whole input replaces what streamed: the partials are not written.
      fold.partial = "";
      this.flushText(fold);
      this.write(e);
      return;
    }
    if (type === "block") {
      const fold = this.fold(str(r["parent"]), str(r["key"]));
      this.flushText(fold);
      this.flushPartial(fold);
      this.write(e);
      return;
    }
    if (type === "finish") {
      const fold = this.fold(str(r["parent"]), str(r["key"]));
      this.flushText(fold);
      this.flushPartial(fold);
      this.write(e);
      return;
    }
    if (type === "result") {
      this.flushKey(str(r["id"]));
      this.write(e);
      return;
    }
    if (type === "thinkingTokens") {
      const fold = this.fold(str(r["parent"]), str(r["key"]));
      this.flushText(fold);
      this.write(e);
      return;
    }
    this.write(e);
  }

  private fold(parent: string, key: string): Fold {
    const slot = parent + "\u0000" + key;
    let fold = this.folds.get(slot);
    if (fold === undefined) {
      fold = new Fold(slot, parent, key);
      this.folds.set(slot, fold);
    }
    return fold;
  }

  private flushText(fold: Fold): void {
    if (fold.delta.length === 0) return;
    const text = fold.delta;
    fold.delta = "";
    const e: unknown = fold.parent.length > 0 ? { type: "text", parent: fold.parent, key: fold.key, delta: text } : { type: "text", key: fold.key, delta: text };
    this.write(e);
    this.drop(fold);
  }

  private flushPartial(fold: Fold): void {
    if (fold.partial.length === 0) return;
    const json = fold.partial;
    fold.partial = "";
    const e: unknown = fold.parent.length > 0 ? { type: "partial", parent: fold.parent, key: fold.key, json: json } : { type: "partial", key: fold.key, json: json };
    this.write(e);
    this.drop(fold);
  }

  /** Fold `key` is written (a call's result has the key but not the block's parent). */
  private flushKey(key: string): void {
    const folds: Fold[] = [];
    for (const fold of this.folds.values()) if (fold.key === key) folds.push(fold);
    for (const fold of folds) {
      this.flushText(fold);
      this.flushPartial(fold);
    }
  }

  private flushAll(): void {
    const folds: Fold[] = [];
    for (const fold of this.folds.values()) folds.push(fold);
    for (const fold of folds) {
      this.flushText(fold);
      this.flushPartial(fold);
    }
  }

  private drop(fold: Fold): void {
    if (fold.delta.length > 0 || fold.partial.length > 0) return;
    this.folds.delete(fold.slot);
  }

  private write(e: unknown): void {
    if (this.id.length === 0) return;
    const at = this.clock > 0 ? this.clock : Date.now();
    this.sink.transcriptEvents(this.agent, this.id, at, [e]);
  }
}

/** A conversation rebuilt from its transcript. */
export class TranscriptReplay {
  readonly model = new ChatModel();
  readonly info = new StatusInfo();
}

/** Apply transcript text to `model` and `info`, without the agent and without recording anything. */
export const applyTranscript = (text: string, model: ChatModel, info: StatusInfo): void => {
  for (const line of text.split("\n")) {
    if (line.length === 0) continue;
    const r = recordOf(parseJson(line));
    if (r === null) continue;
    const at = num(r["at"], 0);
    const batch: unknown[] = [];
    if (at > 0) batch.push({ type: "at", ms: at });
    for (const e of listOf(r["events"])) batch.push(e);
    applyEvents(model, info, batch, null);
  }
};

/** Read transcript text and rebuild the conversation it holds, without the agent. */
export const replayTranscript = (text: string): TranscriptReplay => {
  const replay = new TranscriptReplay();
  applyTranscript(text, replay.model, replay.info);
  return replay;
};
