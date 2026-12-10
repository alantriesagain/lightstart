/**
 * @file A turn's events as an async iterable: the agent's reader pushes events as its process
 * writes them, and the caller's loop waits for the next one until the turn ends.
 */
import type { AgentEvent } from "./types.ts";

export class EventChannel {
  private readonly queue: AgentEvent[] = [];
  private waiter: (() => void) | null = null;
  private ended = false;

  push(event: AgentEvent): void {
    if (this.ended) return;
    this.queue.push(event);
    this.wake();
  }

  end(): void {
    this.ended = true;
    this.wake();
  }

  /** Push `event`, then end the turn (a `done` or `error` is still yielded). */
  finish(event: AgentEvent): void {
    this.push(event);
    this.end();
  }

  private wake(): void {
    const waiter = this.waiter;
    this.waiter = null;
    if (waiter !== null) waiter();
  }

  async *iterate(): AsyncIterable<AgentEvent> {
    while (true) {
      while (this.queue.length === 0 && !this.ended) await new Promise<void>((resolve) => (this.waiter = resolve));
      const next = this.queue.shift();
      if (next === undefined) return;
      yield next;
    }
  }
}
