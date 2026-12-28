/**
 * @file A fake ImageLoader for the `<img>` tests: it records requests and
 * cancellations and lets the test deliver a state to every listener of a path.
 */
import { ImageLoader } from "./image.ts";
import type { ImageListener, ImageState } from "./image.ts";

class PendingImage {
  path: string;
  maxCols: number;
  maxRows: number;
  listener: ImageListener;

  constructor(path: string, maxCols: number, maxRows: number, listener: ImageListener) {
    this.path = path;
    this.maxCols = maxCols;
    this.maxRows = maxRows;
    this.listener = listener;
  }
}

export class FakeImageLoader extends ImageLoader {
  requests: string[];
  cancelled: string[];
  pending: PendingImage[];

  constructor() {
    super();
    this.requests = [];
    this.cancelled = [];
    this.pending = [];
  }

  override request(path: string, maxCols: number, maxRows: number, listener: ImageListener): void {
    this.requests.push(path + "|" + String(maxCols) + "|" + String(maxRows));
    this.pending.push(new PendingImage(path, maxCols, maxRows, listener));
  }

  override cancel(path: string, maxCols: number, maxRows: number, listener: ImageListener): void {
    this.cancelled.push(path + "|" + String(maxCols) + "|" + String(maxRows));
    for (let i = this.pending.length - 1; i >= 0; i--) {
      const p = this.pending[i];
      if (p.path === path && p.maxCols === maxCols && p.maxRows === maxRows && p.listener === listener) this.pending.splice(i, 1);
    }
  }

  deliver(path: string, state: ImageState): void {
    const copy = this.pending.slice();
    for (const p of copy) {
      if (p.path === path) p.listener.update(state);
    }
  }

  listening(path: string): boolean {
    for (const p of this.pending) if (p.path === path) return true;
    return false;
  }

  lastRequest(path: string): string {
    for (let i = this.requests.length - 1; i >= 0; i--) {
      const text = this.requests[i];
      if (text.startsWith(path + "|")) return text;
    }
    return "";
  }
}
