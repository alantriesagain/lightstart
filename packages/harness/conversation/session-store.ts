// What a conversation keeps about its sessions and reads back: a session's record (its title, the
// model it ran on, its costs, the commit it started on, the file shown in it) and each agent's
// rate limits as it last reported them. The app's store holds them wherever it keeps its data; the
// conversation reads and writes them through this class.

export class SessionMeta {
  /** The agent's session id. */
  id = "";
  /** lightcode's own record id (the records folder), when a record has one ("" before it is known). */
  recordId = "";
  folder = "";
  /** Every folder the session may write in, the one it started in first. */
  folders: string[] = [];
  title = "";
  /** "claude" or "user". */
  titleBy = "";
  createdMs = 0;
  updatedMs = 0;
  costUsd = 0;
  thinkingTokens = 0;
  /** The model alias the session runs on ("opus[1m]"), resumed with it. */
  model = "";
  effort = "";
  /** The context window the CLI last reported for it (0: not seen). */
  contextWindow = 0;
  /** The commit HEAD was on when the session started ("" before its first turn). */
  baseCommit = "";
  /** The file the code column last showed in it (folder-relative), opened again when it is resumed. */
  file = "";
  /** The agent the session belongs to ("claude", or the id a plugin's agent has), resumed with it; "" in a record from before it was kept. */
  agent = "";

  /** The record as a sessions model row. */
  toRow(): Record<string, unknown> {
    return {
      id: this.id,
      title: this.title,
      titleBy: this.titleBy,
      createdMs: this.createdMs,
      updatedMs: this.updatedMs,
      costUsd: this.costUsd,
      thinkingTokens: this.thinkingTokens,
      model: this.model,
      effort: this.effort,
      contextWindow: this.contextWindow,
      baseCommit: this.baseCommit,
      file: this.file,
      agent: this.agent,
    };
  }
}

export class LimitWindow {
  /** Percent used, -1 when unknown. */
  usedPercent = -1;
  /** Epoch seconds. */
  resetsAt = 0;
}

export class Limits {
  fiveHour = new LimitWindow();
  sevenDay = new LimitWindow();
  updatedMs = 0;
}

/** The records' store, as the conversation uses it. */
export abstract class SessionStore {
  /** Agent `agent`'s rate limits as last reported. */
  abstract limits(agent: string): Limits;
  /** Session `id`'s record in `folder`, or null. */
  abstract session(id: string, folder: string): SessionMeta | null;
  /** Session `id`'s record in `folder`, made when there is none. */
  abstract sessionOrNew(id: string, folder: string): SessionMeta;
  abstract saveSession(m: SessionMeta): void;
  /** Session `id`'s transcript text in `folder` ("" when it has none). */
  abstract transcript(id: string, folder: string): string;
}
