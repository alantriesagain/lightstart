/**
 * @file The image store behind `<img>`: local image paths decoded
 * asynchronously in child processes (at most two at once, a five second
 * timeout), raw RGBA blended over a background into packed pixels and kept
 * in an LRU cache capped in bytes. Equal requests share one decode, remote
 * sources are refused without network access, and stdout is parsed as bytes
 * with its length checked against the header.
 */
import { spawn, type ChildProcess } from "node:child_process";
import { statSync } from "node:fs";
import { ImageLoader } from "@lightstart/light/native/tui/image.ts";
import type { ImageListener, ImageState } from "@lightstart/light/native/tui/image.ts";
import { ImageState as ImageStateClass } from "@lightstart/light/native/tui/image.ts";
import { terminalGraphics } from "@lightstart/light/native/tui/graphics.ts";
import type { ImageGraphic } from "@lightstart/light/native/tui/graphics.ts";
import { COLOR_DEFAULT, TRUECOLOR_FLAG } from "@lightstart/light/native/tui/style.ts";

const DEFAULT_MAX_CACHE_BYTES = 32 * 1024 * 1024;
const DEFAULT_TIMEOUT_MS = 5000;
const MAX_DECODERS = 2;
const MAX_STDERR_BYTES = 4096;
/** The most a decoder's header line takes. */
const MAX_HEADER_BYTES = 64;
/** How many images that did not decode are remembered, so none is decoded again until its file changes. */
const MAX_FAILURES = 256;

/** How an ImageStore spawns its decoder and how it caches and blends pixels. */
export interface ImageStoreOptions {
  /** The decoder program and leading arguments; the store appends path, max width and max height in pixels. */
  decoder: string[];
  /** The packed background color, or COLOR_DEFAULT for transparent pixels to keep the terminal default. */
  background?: number;
  /** The pixel cache cap in bytes, 32 MiB by default. */
  maxCacheBytes?: number;
  /** How long a decoder may run before it is killed, 5 seconds by default. */
  timeoutMs?: number;
}

/** The cells an image takes, one cell being one pixel wide and two pixels tall. */
export class CellSize {
  cols: number;
  rows: number;

  constructor(cols: number, rows: number) {
    this.cols = cols;
    this.rows = rows;
  }
}

/** The cells `width` by `height` pixels take in a `maxCols` by `maxRows` cell box. */
export const cellSize = (width: number, height: number, maxCols: number, maxRows: number): CellSize => {
  const mw = maxCols > 0 ? Math.floor(maxCols) : 1;
  const mh = maxRows > 0 ? Math.floor(maxRows) : 1;
  let w = width > 0 ? Math.floor(width) : 0;
  let h = height > 0 ? Math.floor(height) : 0;
  if (w <= 0 || h <= 0) return new CellSize(1, 1);
  const maxPixelsW = mw;
  const maxPixelsH = mh * 2;
  if (w > maxPixelsW || h > maxPixelsH) {
    if (maxPixelsW * h <= maxPixelsH * w) {
      const sourceW = w;
      w = maxPixelsW;
      h = Math.max(1, Math.min(maxPixelsH, Math.round((h * maxPixelsW) / sourceW)));
    } else {
      const sourceH = h;
      h = maxPixelsH;
      w = Math.max(1, Math.min(maxPixelsW, Math.round((w * maxPixelsH) / sourceH)));
    }
  }
  let cols = Math.max(1, w);
  let rows = Math.max(1, Math.ceil(h / 2));
  if (cols > mw) cols = mw;
  if (rows > mh) rows = mh;
  return new CellSize(cols, rows);
};

class CacheEntry {
  key: string;
  width: number;
  height: number;
  originalWidth: number;
  originalHeight: number;
  pixels: Int32Array;
  graphic: ImageGraphic | null;
  bytes: number;

  constructor(key: string, width: number, height: number, originalWidth: number, originalHeight: number, pixels: Int32Array, graphic: ImageGraphic | null) {
    this.key = key;
    this.width = width;
    this.height = height;
    this.originalWidth = originalWidth;
    this.originalHeight = originalHeight;
    this.pixels = pixels;
    this.graphic = graphic;
    this.bytes = pixels.byteLength;
  }
}

class DecodeJob {
  key: string;
  path: string;
  cols: number;
  rows: number;
  maxWidth: number;
  maxHeight: number;
  cellWidth: number;
  cellHeight: number;
  state: ImageState;
  listeners: ImageListener[];
  child: ChildProcess | null;
  started: boolean;
  finished: boolean;
  cancelled: boolean;
  timedOut: boolean;
  chunks: Uint8Array[];
  stdoutBytes: number;
  stderrChunks: Uint8Array[];
  stderrBytes: number;

  constructor(key: string, path: string, cols: number, rows: number, maxWidth: number, maxHeight: number, cellWidth: number, cellHeight: number) {
    this.key = key;
    this.path = path;
    this.cols = cols;
    this.rows = rows;
    this.maxWidth = maxWidth;
    this.maxHeight = maxHeight;
    this.cellWidth = cellWidth;
    this.cellHeight = cellHeight;
    this.state = ImageStateClass.loading();
    this.listeners = [];
    this.child = null;
    this.started = false;
    this.finished = false;
    this.cancelled = false;
    this.timedOut = false;
    this.chunks = [];
    this.stdoutBytes = 0;
    this.stderrChunks = [];
    this.stderrBytes = 0;
  }
}

class ParsedOutput {
  width: number;
  height: number;
  originalWidth: number;
  originalHeight: number;
  rgba: Uint8Array | null;
  error: string;

  constructor() {
    this.width = 0;
    this.height = 0;
    this.originalWidth = 0;
    this.originalHeight = 0;
    this.rgba = null;
    this.error = "";
  }
}

const remoteSource = (path: string): boolean => {
  const lower = path.toLowerCase();
  return lower.startsWith("http:") || lower.startsWith("https:") || lower.startsWith("data:");
};

const stampOf = (path: string): string | null => {
  try {
    const st = statSync(path);
    return String(Math.floor(st.mtimeMs)) + ":" + String(st.size);
  } catch {
    return null;
  }
};

const boxOf = (n: number): number => (n > 0 ? Math.floor(n) : 1);

const stateOfEntry = (entry: CacheEntry): ImageState =>
  ImageStateClass.ready(entry.width, entry.height, entry.originalWidth, entry.originalHeight, entry.pixels, entry.graphic);

class DecodeBox {
  cellWidth: number;
  cellHeight: number;
  maxWidth: number;
  maxHeight: number;
  cellKey: string;

  constructor(cellWidth: number, cellHeight: number, maxWidth: number, maxHeight: number, cellKey: string) {
    this.cellWidth = cellWidth;
    this.cellHeight = cellHeight;
    this.maxWidth = maxWidth;
    this.maxHeight = maxHeight;
    this.cellKey = cellKey;
  }
}

const decodeBox = (cols: number, rows: number): DecodeBox => {
  const g = terminalGraphics();
  if (g !== null && g.on.value && g.cellWidth > 0 && g.cellHeight > 0) {
    const cw = g.cellWidth;
    const ch = g.cellHeight;
    return new DecodeBox(cw, ch, cols * cw, rows * ch, String(cw) + "x" + String(ch));
  }
  return new DecodeBox(0, 0, cols, rows * 2, "");
};

const joinChunks = (chunks: Uint8Array[]): Uint8Array => {
  let total = 0;
  for (const chunk of chunks) total += chunk.length;
  const out = new Uint8Array(total);
  let at = 0;
  for (const chunk of chunks) {
    out.set(chunk, at);
    at += chunk.length;
  }
  return out;
};

const parseOutput = (job: DecodeJob): ParsedOutput => {
  const parsed = new ParsedOutput();
  if (job.chunks.length === 0) {
    parsed.error = "decoder wrote no header";
    return parsed;
  }
  const bytes = joinChunks(job.chunks);
  let newline = -1;
  for (let i = 0; i < bytes.length; i++) {
    if (bytes[i] === 10) {
      newline = i;
      break;
    }
  }
  if (newline < 0) {
    parsed.error = "decoder wrote no header";
    return parsed;
  }
  const nums: number[] = [];
  let i = 0;
  for (let n = 0; n < 4; n++) {
    if (i >= newline) {
      parsed.error = "invalid decoder header";
      return parsed;
    }
    let value = 0;
    let digits = 0;
    while (i < newline && bytes[i] !== 32) {
      const c = bytes[i];
      if (c < 48 || c > 57) {
        parsed.error = "invalid decoder header";
        return parsed;
      }
      if (value > 100000000) {
        parsed.error = "invalid decoder header";
        return parsed;
      }
      value = value * 10 + (c - 48);
      digits++;
      i++;
    }
    if (digits === 0) {
      parsed.error = "invalid decoder header";
      return parsed;
    }
    nums.push(value);
    if (n < 3) {
      if (i >= newline || bytes[i] !== 32) {
        parsed.error = "invalid decoder header";
        return parsed;
      }
      i++;
    } else if (i !== newline) {
      parsed.error = "invalid decoder header";
      return parsed;
    }
  }
  const width = nums[0];
  const height = nums[1];
  const originalWidth = nums[2];
  const originalHeight = nums[3];
  if (width <= 0 || height <= 0 || originalWidth <= 0 || originalHeight <= 0) {
    parsed.error = "invalid decoder header";
    return parsed;
  }
  if (width > job.maxWidth || height > job.maxHeight) {
    parsed.error = "decoder header does not fit the box";
    return parsed;
  }
  const count = width * height;
  if (!Number.isSafeInteger(count) || count <= 0 || !Number.isSafeInteger(count * 4)) {
    parsed.error = "invalid decoder header";
    return parsed;
  }
  const expected = newline + 1 + count * 4;
  if (bytes.length < expected) {
    parsed.error = "decoder returned too few bytes";
    return parsed;
  }
  if (bytes.length > expected) {
    parsed.error = "decoder returned too many bytes";
    return parsed;
  }
  parsed.width = width;
  parsed.height = height;
  parsed.originalWidth = originalWidth;
  parsed.originalHeight = originalHeight;
  parsed.rgba = bytes.subarray(newline + 1);
  return parsed;
};

const blendRgba = (rgba: Uint8Array, width: number, height: number, background: number): Int32Array => {
  const pixels = new Int32Array(width * height);
  const defaultBackground = background === COLOR_DEFAULT;
  let bgR = 0;
  let bgG = 0;
  let bgB = 0;
  if (!defaultBackground) {
    bgR = (background >> 16) & 255;
    bgG = (background >> 8) & 255;
    bgB = background & 255;
  }
  const count = width * height;
  for (let i = 0; i < count; i++) {
    const at = i * 4;
    const r = rgba[at];
    const g = rgba[at + 1];
    const b = rgba[at + 2];
    const a = rgba[at + 3];
    if (a === 0) {
      pixels[i] = defaultBackground ? COLOR_DEFAULT : TRUECOLOR_FLAG | (bgR << 16) | (bgG << 8) | bgB;
    } else if (a === 255) {
      pixels[i] = TRUECOLOR_FLAG | (r << 16) | (g << 8) | b;
    } else {
      const keep = 255 - a;
      const rr = Math.floor((r * a + bgR * keep + 127) / 255);
      const gg = Math.floor((g * a + bgG * keep + 127) / 255);
      const bb = Math.floor((b * a + bgB * keep + 127) / 255);
      pixels[i] = TRUECOLOR_FLAG | (rr << 16) | (gg << 8) | bb;
    }
  }
  return pixels;
};

/** The averaged RGBA of one output cell area over the background, blended as `blendRgba` does. */
const averageRgba = (rgba: Uint8Array, width: number, height: number, outWidth: number, outHeight: number, background: number): Int32Array => {
  const pixels = new Int32Array(outWidth * outHeight);
  const defaultBackground = background === COLOR_DEFAULT;
  let bgR = 0;
  let bgG = 0;
  let bgB = 0;
  if (!defaultBackground) {
    bgR = (background >> 16) & 255;
    bgG = (background >> 8) & 255;
    bgB = background & 255;
  }
  for (let oy = 0; oy < outHeight; oy++) {
    let y0 = Math.floor((oy * height) / outHeight);
    let y1 = Math.floor(((oy + 1) * height) / outHeight);
    if (y1 <= y0) y1 = y0 + 1;
    if (y0 >= height) y0 = height - 1;
    if (y1 > height) y1 = height;
    for (let ox = 0; ox < outWidth; ox++) {
      let x0 = Math.floor((ox * width) / outWidth);
      let x1 = Math.floor(((ox + 1) * width) / outWidth);
      if (x1 <= x0) x1 = x0 + 1;
      if (x0 >= width) x0 = width - 1;
      if (x1 > width) x1 = width;
      let sr = 0;
      let sg = 0;
      let sb = 0;
      let sa = 0;
      let n = 0;
      for (let y = y0; y < y1; y++) {
        for (let x = x0; x < x1; x++) {
          const at = (y * width + x) * 4;
          sr += rgba[at];
          sg += rgba[at + 1];
          sb += rgba[at + 2];
          sa += rgba[at + 3];
          n++;
        }
      }
      const r = Math.round(sr / n);
      const g = Math.round(sg / n);
      const b = Math.round(sb / n);
      const a = Math.round(sa / n);
      const i = oy * outWidth + ox;
      if (a === 0) {
        pixels[i] = defaultBackground ? COLOR_DEFAULT : TRUECOLOR_FLAG | (bgR << 16) | (bgG << 8) | bgB;
      } else if (a === 255) {
        pixels[i] = TRUECOLOR_FLAG | (r << 16) | (g << 8) | b;
      } else {
        const keep = 255 - a;
        const rr = Math.floor((r * a + bgR * keep + 127) / 255);
        const gg = Math.floor((g * a + bgG * keep + 127) / 255);
        const bb = Math.floor((b * a + bgB * keep + 127) / 255);
        pixels[i] = TRUECOLOR_FLAG | (rr << 16) | (gg << 8) | bb;
      }
    }
  }
  return pixels;
};

/** The async decoder and LRU pixel cache behind light's `<img>`. */
export class ImageStore {
  decoder: string[];
  background: number;
  maxCacheBytes: number;
  timeoutMs: number;
  cache: Map<string, CacheEntry>;
  cacheBytes: number;
  /** Why each image that did not decode did not, by its key, the oldest first. */
  failures: Map<string, ImageState>;
  jobs: Map<string, DecodeJob>;
  queue: DecodeJob[];
  running: number;

  constructor(options: ImageStoreOptions) {
    this.decoder = options.decoder.slice();
    this.background = options.background ?? COLOR_DEFAULT;
    this.maxCacheBytes = options.maxCacheBytes ?? DEFAULT_MAX_CACHE_BYTES;
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    this.cache = new Map();
    this.cacheBytes = 0;
    this.failures = new Map();
    this.jobs = new Map();
    this.queue = [];
    this.running = 0;
  }

  keyOf(path: string, stamp: string, cols: number, rows: number, cellKey: string): string {
    return path + "\u001f" + stamp + "\u001f" + String(cols) + "\u001f" + String(rows) + "\u001f" + cellKey;
  }

  private dropCache(key: string, entry: CacheEntry): void {
    this.cache.delete(key);
    this.cacheBytes -= entry.bytes;
    if (this.cacheBytes < 0) this.cacheBytes = 0;
  }

  cached(key: string): CacheEntry | null {
    const entry = this.cache.get(key);
    if (entry === undefined) return null;
    this.cache.delete(key);
    this.cache.set(key, entry);
    return entry;
  }

  putCache(entry: CacheEntry): void {
    const old = this.cache.get(entry.key);
    if (old !== undefined) {
      this.cache.delete(entry.key);
      this.cacheBytes -= old.bytes;
    }
    if (entry.bytes > this.maxCacheBytes) return;
    this.cache.set(entry.key, entry);
    this.cacheBytes += entry.bytes;
    while (this.cacheBytes > this.maxCacheBytes) {
      let firstKey: string | null = null;
      for (const [k] of this.cache) {
        firstKey = k;
        break;
      }
      if (firstKey === null) break;
      const first = this.cache.get(firstKey);
      if (first === undefined) break;
      this.cache.delete(firstKey);
      this.cacheBytes -= first.bytes;
    }
  }

  /** The current state for a path in a cell box, starting a decode if needed. */
  get(path: string, maxCols: number, maxRows: number): ImageState {
    if (remoteSource(path)) return ImageStateClass.failed("remote images are not supported");
    const cols = boxOf(maxCols);
    const rows = boxOf(maxRows);
    const stamp = stampOf(path);
    if (stamp === null) return ImageStateClass.failed("not found");
    const box = decodeBox(cols, rows);
    const key = this.keyOf(path, stamp, cols, rows, box.cellKey);
    const entry = this.cached(key);
    if (entry !== null) {
      if (entry.graphic === null || entry.graphic.ready) return stateOfEntry(entry);
      this.dropCache(key, entry);
    }
    const failed = this.failures.get(key);
    if (failed !== undefined) return failed;
    const job = this.jobs.get(key);
    if (job !== undefined) return job.state;
    this.startJob(key, path, cols, rows, box);
    return ImageStateClass.loading();
  }

  /** Ask for an image and hear its state changes through `listener`. */
  request(path: string, maxCols: number, maxRows: number, listener: ImageListener): void {
    if (remoteSource(path)) {
      listener.update(ImageStateClass.failed("remote images are not supported"));
      return;
    }
    const cols = boxOf(maxCols);
    const rows = boxOf(maxRows);
    const stamp = stampOf(path);
    if (stamp === null) {
      listener.update(ImageStateClass.failed("not found"));
      return;
    }
    const box = decodeBox(cols, rows);
    const key = this.keyOf(path, stamp, cols, rows, box.cellKey);
    const entry = this.cached(key);
    if (entry !== null) {
      if (entry.graphic === null || entry.graphic.ready) {
        listener.update(stateOfEntry(entry));
        return;
      }
      this.dropCache(key, entry);
    }
    const failed = this.failures.get(key);
    if (failed !== undefined) {
      listener.update(failed);
      return;
    }
    const existing = this.jobs.get(key);
    if (existing !== undefined) {
      if (existing.listeners.indexOf(listener) < 0) existing.listeners.push(listener);
      listener.update(existing.state);
      return;
    }
    const job = new DecodeJob(key, path, cols, rows, box.maxWidth, box.maxHeight, box.cellWidth, box.cellHeight);
    job.listeners.push(listener);
    this.jobs.set(key, job);
    listener.update(job.state);
    this.enqueue(job);
  }

  /** Stop hearing a request; a decode with no listeners left is cancelled. */
  cancel(path: string, maxCols: number, maxRows: number, listener: ImageListener): void {
    if (remoteSource(path)) return;
    const cols = boxOf(maxCols);
    const rows = boxOf(maxRows);
    const stamp = stampOf(path);
    if (stamp === null) return;
    const box = decodeBox(cols, rows);
    const key = this.keyOf(path, stamp, cols, rows, box.cellKey);
    let job: DecodeJob | undefined = this.jobs.get(key);
    let jobKey = key;
    if (job === undefined || job.listeners.indexOf(listener) < 0) {
      job = undefined;
      for (const [k, candidate] of this.jobs) {
        if (candidate.path === path && candidate.cols === cols && candidate.rows === rows && candidate.listeners.indexOf(listener) >= 0) {
          job = candidate;
          jobKey = k;
          break;
        }
      }
    }
    if (job === undefined) return;
    const at = job.listeners.indexOf(listener);
    if (at < 0) return;
    job.listeners.splice(at, 1);
    if (job.listeners.length > 0) return;
    job.cancelled = true;
    // Out of the map at once: the same image asked for again before the child is gone is a new job.
    this.jobs.delete(jobKey);
    if (job.started) {
      if (job.child !== null) job.child.kill("SIGKILL");
    } else {
      const qi = this.queue.indexOf(job);
      if (qi >= 0) this.queue.splice(qi, 1);
      this.finishJob(job, null, null);
    }
  }

  startJob(key: string, path: string, cols: number, rows: number, box: DecodeBox): void {
    const job = new DecodeJob(key, path, cols, rows, box.maxWidth, box.maxHeight, box.cellWidth, box.cellHeight);
    this.jobs.set(key, job);
    this.enqueue(job);
  }

  enqueue(job: DecodeJob): void {
    if (this.running < MAX_DECODERS) this.runJob(job);
    else this.queue.push(job);
  }

  pump(): void {
    while (this.running < MAX_DECODERS && this.queue.length > 0) {
      const next = this.queue.shift();
      if (next === undefined) break;
      if (next.finished || next.cancelled) continue;
      this.runJob(next);
    }
  }

  runJob(job: DecodeJob): void {
    job.started = true;
    this.running++;
    const args = this.decoder.slice(1).concat([job.path, String(job.maxWidth), String(job.maxHeight)]);
    let child: ChildProcess;
    try {
      child = spawn(this.decoder[0], args, { stdio: ["ignore", "pipe", "pipe"] });
    } catch (err) {
      const message = err instanceof Error ? err.message : "cannot start decoder";
      this.finishJob(job, ImageStateClass.failed(message), null);
      return;
    }
    job.child = child;
    const timer = setTimeout(() => {
      if (job.finished || job.cancelled) return;
      job.timedOut = true;
      try {
        child.kill("SIGKILL");
      } catch {
      }
    }, this.timeoutMs);
    timer.unref();
    child.stdout!.on("data", (chunk: Buffer) => {
      if (job.finished || job.cancelled) return;
      job.stdoutBytes += chunk.length;
      if (job.stdoutBytes > MAX_HEADER_BYTES + job.maxWidth * job.maxHeight * 4) {
        this.fail(job, "decoder returned too many bytes");
        child.kill("SIGKILL");
        return;
      }
      job.chunks.push(chunk);
    });
    child.stderr!.on("data", (chunk: Buffer) => {
      if (job.finished || job.cancelled || job.stderrBytes >= MAX_STDERR_BYTES) return;
      const room = MAX_STDERR_BYTES - job.stderrBytes;
      const piece = chunk.length > room ? chunk.subarray(0, room) : chunk;
      job.stderrChunks.push(piece);
      job.stderrBytes += piece.length;
    });
    child.on("error", (err: Error) => {
      if (job.finished) return;
      const message = err.message.length > 0 ? err.message : "cannot start decoder";
      this.finishJob(job, ImageStateClass.failed(message), null);
    });
    child.on("close", (code: number | null) => {
      if (job.finished) return;
      if (job.cancelled) {
        this.finishJob(job, null, null);
        return;
      }
      if (job.timedOut) {
        this.fail(job, "timed out");
        return;
      }
      if (code !== 0) {
        const stderr = joinChunks(job.stderrChunks);
        const message = new TextDecoder().decode(stderr).trim();
        this.fail(job, message.length > 0 ? message : "decoder exited with code " + String(code));
        return;
      }
      const parsed = parseOutput(job);
      if (parsed.error !== "" || parsed.rgba === null) {
        this.fail(job, parsed.error.length > 0 ? parsed.error : "invalid decoder output");
        return;
      }
      let width = parsed.width;
      let height = parsed.height;
      let pixels: Int32Array;
      let graphic: ImageGraphic | null = null;
      if (job.cellWidth > 0 && job.cellHeight > 0) {
        let cellCols = Math.ceil(parsed.width / job.cellWidth);
        let cellRows = Math.ceil(parsed.height / job.cellHeight);
        if (cellCols < 1) cellCols = 1;
        if (cellRows < 1) cellRows = 1;
        if (cellCols > job.cols) cellCols = job.cols;
        if (cellRows > job.rows) cellRows = job.rows;
        width = cellCols;
        height = cellRows * 2;
        pixels = averageRgba(parsed.rgba, parsed.width, parsed.height, cellCols, cellRows * 2, this.background);
        const g = terminalGraphics();
        if (g !== null) graphic = g.send(parsed.width, parsed.height, parsed.rgba, cellCols, cellRows);
      } else {
        pixels = blendRgba(parsed.rgba, parsed.width, parsed.height, this.background);
      }
      const state = ImageStateClass.ready(width, height, parsed.originalWidth, parsed.originalHeight, pixels, graphic);
      const entry = new CacheEntry(job.key, width, height, parsed.originalWidth, parsed.originalHeight, pixels, graphic);
      this.finishJob(job, state, entry);
    });
  }

  /** End a job whose decoder ran and gave no image, and remember it. */
  fail(job: DecodeJob, message: string): void {
    const state = ImageStateClass.failed(message);
    this.failures.set(job.key, state);
    if (this.failures.size > MAX_FAILURES) {
      for (const [oldest] of this.failures) {
        this.failures.delete(oldest);
        break;
      }
    }
    this.finishJob(job, state, null);
  }

  finishJob(job: DecodeJob, state: ImageState | null, entry: CacheEntry | null): void {
    if (job.finished) return;
    job.finished = true;
    if (this.jobs.get(job.key) === job) this.jobs.delete(job.key);
    if (job.started) {
      job.started = false;
      job.child = null;
      this.running--;
      if (this.running < 0) this.running = 0;
    }
    if (entry !== null) this.putCache(entry);
    if (!job.cancelled && state !== null) {
      job.state = state;
      const listeners = job.listeners.slice();
      job.listeners.length = 0;
      for (const listener of listeners) listener.update(state);
    }
    this.pump();
  }
}

/** The ImageLoader that lets light's `<img>` ask an ImageStore. */
export class TuiImageLoader extends ImageLoader {
  store: ImageStore;

  constructor(store: ImageStore) {
    super();
    this.store = store;
  }

  override request(path: string, maxCols: number, maxRows: number, listener: ImageListener): void {
    this.store.request(path, maxCols, maxRows, listener);
  }

  override cancel(path: string, maxCols: number, maxRows: number, listener: ImageListener): void {
    this.store.cancel(path, maxCols, maxRows, listener);
  }
}
