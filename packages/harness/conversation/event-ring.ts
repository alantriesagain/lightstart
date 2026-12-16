// The conversation's event batches, kept as text for a viewer that follows the session from
// another lightcode (src/hub/control.ts, GET /control/events): the latest few batches and bytes,
// the oldest dropped first, each with a number that only grows; a reset line says the conversation
// started over and clears what was kept before it. The batches are the exact JSON text a plugin
// handed to `conversation.apply`, so a viewer replays them into a chat of its own.

/** One kept batch: its number, the JSON text of the events, or a reset of the conversation. */
export class EventBatchRecord {
  readonly seq: number;
  readonly events: string;
  readonly reset: boolean;

  constructor(seq: number, events: string, reset: boolean) {
    this.seq = seq;
    this.events = events;
    this.reset = reset;
  }
}

/** A viewer of the ring: `onBatch` hears each batch as it comes. */
export class EventRingListener {
  readonly onBatch: (batch: EventBatchRecord) => void;

  constructor(onBatch: (batch: EventBatchRecord) => void) {
    this.onBatch = onBatch;
  }
}

/** How many batches and how many bytes of their text a ring keeps by default. */
export const RING_MAX_BATCHES = 4000;
export const RING_MAX_BYTES = 16 * 1024 * 1024;

/** The conversation's batches, latest kept within a bound, numbered; viewers hear new ones as they come. */
export class EventRing {
  maxBatches = RING_MAX_BATCHES;
  maxBytes = RING_MAX_BYTES;
  private seq = 0;
  private kept: EventBatchRecord[] = [];
  private bytes = 0;
  private listeners: EventRingListener[] = [];

  /** The number of the latest batch (0 before any). */
  latestSeq(): number {
    return this.seq;
  }

  /** Add a batch of events, as its JSON text; its record. */
  add(events: string): EventBatchRecord {
    const batch = new EventBatchRecord(this.seq + 1, events, false);
    this.push(batch);
    return batch;
  }

  /** Record that the conversation started over, dropping every batch kept before it. */
  reset(): EventBatchRecord {
    while (this.kept.length > 0) {
      const old = this.kept.shift();
      if (old !== undefined) this.bytes -= byteLength(old.events);
    }
    const batch = new EventBatchRecord(this.seq + 1, "[]", true);
    this.push(batch);
    return batch;
  }

  /** The kept batches after `seq`, oldest first (from the oldest kept when `seq` is 0 or older). */
  since(seq: number): EventBatchRecord[] {
    const out: EventBatchRecord[] = [];
    for (const batch of this.kept) if (batch.seq > seq) out.push(batch);
    return out;
  }

  /** Hear new batches; `listener` is kept until `unfollow`. */
  follow(onBatch: (batch: EventBatchRecord) => void): EventRingListener {
    const listener = new EventRingListener(onBatch);
    this.listeners.push(listener);
    return listener;
  }

  /** Stop hearing new batches. */
  unfollow(listener: EventRingListener): void {
    const at = this.listeners.indexOf(listener);
    if (at >= 0) this.listeners.splice(at, 1);
  }

  private push(batch: EventBatchRecord): void {
    this.seq = batch.seq;
    this.kept.push(batch);
    this.bytes += byteLength(batch.events);
    while (this.kept.length > 1 && (this.kept.length > this.maxBatches || this.bytes > this.maxBytes)) {
      const old = this.kept.shift();
      if (old !== undefined) this.bytes -= byteLength(old.events);
    }
    const listeners = this.listeners.slice();
    for (const listener of listeners) listener.onBatch(batch);
  }
}

const byteLength = (text: string): number => Buffer.byteLength(text, "utf8");
