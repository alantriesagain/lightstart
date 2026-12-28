/**
 * @file Measure a page in headless Chromium over the DevTools protocol: load
 * it at a viewport, run the same scripted steps on every run, and answer the
 * median performance counters, navigation timing and frame statistics.
 *
 * Chromium is launched with its own profile and a debugging port of its
 * choosing. Each run gets a fresh page with its cache disabled, so the load of
 * the first run and of the last measure the same cold page. A step's counters
 * are the difference from just before it, while the load's are the totals since
 * the navigation.
 */

import { spawn } from "node:child_process";
import type { ChildProcess } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { frameStats, FRAME_NAMES, median, METRIC_NAMES } from "./stats.ts";
import type { MetricName } from "./stats.ts";
import type { FrameStats, LoadMeasurement, MeasureOptions, Measurement, Metrics, RunMeasurement, StepMeasurement, Timing, Viewport } from "./types.ts";

const CDP_METRIC_NAMES: Record<MetricName, string> = {
  jsHeapUsedSize: "JSHeapUsedSize",
  jsHeapTotalSize: "JSHeapTotalSize",
  nodes: "Nodes",
  documents: "Documents",
  layoutCount: "LayoutCount",
  recalcStyleCount: "RecalcStyleCount",
  layoutDuration: "LayoutDuration",
  recalcStyleDuration: "RecalcStyleDuration",
  scriptDuration: "ScriptDuration",
  taskDuration: "TaskDuration",
};

interface CdpReply {
  id?: number;
  method?: string;
  params?: unknown;
  result?: unknown;
  error?: { message?: string };
}

interface Pending {
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
}

class Cdp {
  private readonly socket: WebSocket;
  private nextId = 1;
  private readonly pending = new Map<number, Pending>();
  private readonly listeners = new Map<string, Set<(params: unknown) => void>>();

  constructor(socket: WebSocket) {
    this.socket = socket;
    socket.addEventListener("message", (event) => {
      const data = typeof event.data === "string" ? event.data : "";
      if (data !== "") this.receive(data);
    });
    socket.addEventListener("close", () => {
      for (const entry of this.pending.values()) entry.reject(new Error("Chromium closed the DevTools connection"));
      this.pending.clear();
    });
  }

  static async connect(url: string): Promise<Cdp> {
    const socket = new WebSocket(url);
    await new Promise<void>((resolve, reject) => {
      socket.addEventListener("open", () => resolve(), { once: true });
      socket.addEventListener("error", () => reject(new Error(`Could not connect to ${url}`)), { once: true });
    });
    return new Cdp(socket);
  }

  send(method: string, params: Record<string, unknown>, sessionId?: string): Promise<unknown> {
    const id = this.nextId++;
    const message: Record<string, unknown> = { id, method, params };
    if (sessionId !== undefined) message.sessionId = sessionId;
    return new Promise<unknown>((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.socket.send(JSON.stringify(message));
    });
  }

  on(event: string, listener: (params: unknown) => void): () => void {
    const listeners = this.listeners.get(event) ?? new Set<(params: unknown) => void>();
    listeners.add(listener);
    this.listeners.set(event, listeners);
    return () => {
      listeners.delete(listener);
    };
  }

  waitFor(event: string, timeout: number): Promise<unknown> {
    return new Promise<unknown>((resolve, reject) => {
      const timer = setTimeout(() => {
        off();
        reject(new Error(`Timed out after ${timeout} ms waiting for ${event}`));
      }, timeout);
      const off = this.on(event, (params) => {
        clearTimeout(timer);
        off();
        resolve(params);
      });
    });
  }

  close(): void {
    this.socket.close();
  }

  private receive(data: string): void {
    let message: CdpReply;
    try {
      message = JSON.parse(data) as CdpReply;
    } catch {
      return;
    }
    if (typeof message.id === "number") {
      const entry = this.pending.get(message.id);
      if (!entry) return;
      this.pending.delete(message.id);
      if (message.error) entry.reject(new Error(message.error.message ?? "DevTools error"));
      else entry.resolve(message.result);
      return;
    }
    if (typeof message.method === "string") {
      const listeners = this.listeners.get(message.method);
      if (listeners) for (const listener of listeners) listener(message.params);
    }
  }
}

interface Launched {
  child: ChildProcess;
  url: string;
}

const launch = async (chromium: string, profile: string, timeout: number): Promise<Launched> => {
  const args = [
    "--headless=new",
    "--remote-debugging-port=0",
    `--user-data-dir=${profile}`,
    "--no-first-run",
    "--no-default-browser-check",
    "--disable-background-networking",
    "--disable-extensions",
    "--disable-sync",
    "--hide-scrollbars",
    "--mute-audio",
    "about:blank",
  ];
  if (typeof process.getuid === "function" && process.getuid() === 0) args.push("--no-sandbox");
  const child = spawn(chromium, args, { stdio: ["ignore", "ignore", "pipe"] });
  const stderr = child.stderr;
  if (!stderr) throw new Error("Chromium has no stderr to read its debugging address from");
  const url = await new Promise<string>((resolve, reject) => {
    let output = "";
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error(`Chromium did not open a DevTools port within ${timeout} ms: ${output.trim()}`));
    }, timeout);
    const onData = (chunk: Buffer): void => {
      output += chunk.toString();
      const match = output.match(/DevTools listening on (ws:\/\/\S+)/);
      if (match) {
        cleanup();
        resolve(match[1]);
      }
    };
    const onExit = (code: number | null): void => {
      cleanup();
      reject(new Error(`Chromium exited with code ${code ?? "unknown"} before opening a DevTools port: ${output.trim()}`));
    };
    const onError = (error: Error): void => {
      cleanup();
      reject(new Error(`Could not start ${chromium}: ${error.message}`));
    };
    const cleanup = (): void => {
      clearTimeout(timer);
      stderr.off("data", onData);
      child.off("exit", onExit);
      child.off("error", onError);
    };
    stderr.on("data", onData);
    child.once("exit", onExit);
    child.once("error", onError);
  });
  return { child, url };
};

const stop = async (child: ChildProcess): Promise<void> => {
  if (child.exitCode !== null || child.signalCode !== null) return;
  await new Promise<void>((resolve) => {
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      resolve();
    }, 3000);
    child.once("exit", () => {
      clearTimeout(timer);
      resolve();
    });
    child.kill("SIGTERM");
  });
};

const wait = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

const RECORD = `(() => {
  const previous = window.__lightPerf;
  if (previous) previous.stop();
  const intervals = [];
  let last = 0;
  let active = true;
  let raf = 0;
  const frame = (time) => {
    if (!active) return;
    if (last > 0) intervals.push(time - last);
    last = time;
    raf = requestAnimationFrame(frame);
  };
  raf = requestAnimationFrame(frame);
  window.__lightPerf = {
    stop: () => {
      active = false;
      cancelAnimationFrame(raf);
      return intervals;
    },
  };
})()`;

const STOP = `(() => {
  const recorder = window.__lightPerf;
  return recorder ? recorder.stop() : [];
})()`;

const NEXT_FRAME = `new Promise((resolve) => requestAnimationFrame(() => resolve(null)))`;

const TIMING = `(() => {
  const nav = performance.getEntriesByType("navigation")[0];
  const paint = performance.getEntriesByType("paint").find((entry) => entry.name === "first-contentful-paint");
  return {
    domContentLoaded: nav ? nav.domContentLoadedEventEnd : null,
    load: nav ? nav.loadEventEnd : null,
    firstContentfulPaint: paint ? paint.startTime : null,
  };
})()`;

const asRecord = (value: unknown): Record<string, unknown> =>
  typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};

const count = (value: unknown): number | null => (typeof value === "number" && Number.isFinite(value) ? value : null);

class Session {
  private readonly cdp: Cdp;
  private readonly id: string;

  constructor(cdp: Cdp, id: string) {
    this.cdp = cdp;
    this.id = id;
  }

  send(method: string, params: Record<string, unknown> = {}): Promise<unknown> {
    return this.cdp.send(method, params, this.id);
  }

  waitFor(event: string, timeout: number): Promise<unknown> {
    return this.cdp.waitFor(event, timeout);
  }

  async evaluate<T>(expression: string, awaitPromise = true): Promise<T> {
    const reply = asRecord(await this.send("Runtime.evaluate", { expression, awaitPromise, returnByValue: true, userGesture: true }));
    if (reply.exceptionDetails) {
      const details = asRecord(reply.exceptionDetails);
      const thrown = asRecord(details.exception);
      throw new Error(`The page threw while evaluating: ${String(thrown.description ?? details.text ?? "unknown error")}`);
    }
    return asRecord(reply.result).value as T;
  }

  async metrics(): Promise<Metrics> {
    const reply = asRecord(await this.send("Performance.getMetrics"));
    const listed = Array.isArray(reply.metrics) ? reply.metrics : [];
    const values = new Map<string, number>();
    for (const entry of listed) {
      const metric = asRecord(entry);
      if (typeof metric.name === "string" && typeof metric.value === "number") values.set(metric.name, metric.value);
    }
    const answer = {} as Metrics;
    for (const name of METRIC_NAMES) answer[name] = values.get(CDP_METRIC_NAMES[name]) ?? 0;
    return answer;
  }
}

const delta = (before: Metrics, after: Metrics): Metrics => {
  const answer = {} as Metrics;
  for (const name of METRIC_NAMES) answer[name] = after[name] - before[name];
  return answer;
};

const medianMetrics = (runs: readonly Metrics[]): Metrics => {
  const answer = {} as Metrics;
  for (const name of METRIC_NAMES) answer[name] = median(runs.map((run): number | null => run[name])) ?? 0;
  return answer;
};

const medianFrames = (runs: readonly FrameStats[]): FrameStats => {
  const answer = {} as FrameStats;
  for (const name of FRAME_NAMES) answer[name] = median(runs.map((run): number | null => run[name])) ?? 0;
  return answer;
};

const navigate = async (session: Session, url: string, timeout: number): Promise<void> => {
  const loaded = session.waitFor("Page.loadEventFired", timeout);
  const reply = asRecord(await session.send("Page.navigate", { url }));
  if (typeof reply.errorText === "string" && reply.errorText !== "") throw new Error(`Chromium could not open ${url}: ${reply.errorText}`);
  await loaded;
};

const runOnce = async (cdp: Cdp, options: MeasureOptions, viewport: Viewport, settle: number, timeout: number, steps: readonly { name: string; script: string; wait?: number }[]): Promise<RunMeasurement> => {
  const created = asRecord(await cdp.send("Target.createTarget", { url: "about:blank" }));
  const targetId = String(created.targetId);
  const attached = asRecord(await cdp.send("Target.attachToTarget", { targetId, flatten: true }));
  const session = new Session(cdp, String(attached.sessionId));
  try {
    await session.send("Page.enable");
    await session.send("Performance.enable");
    await session.send("Network.enable");
    await session.send("Network.setCacheDisabled", { cacheDisabled: true });
    await session.send("Emulation.setDeviceMetricsOverride", {
      width: viewport.width,
      height: viewport.height,
      deviceScaleFactor: viewport.deviceScaleFactor,
      mobile: viewport.mobile,
    });
    if (viewport.mobile) await session.send("Emulation.setTouchEmulationEnabled", { enabled: true });
    await navigate(session, options.url, timeout);
    await wait(settle);

    const loadMetrics = await session.metrics();
    const timing = await session.evaluate<Timing>(TIMING);
    const load: LoadMeasurement = {
      metrics: loadMetrics,
      timing: {
        domContentLoaded: count(timing.domContentLoaded),
        load: count(timing.load),
        firstContentfulPaint: count(timing.firstContentfulPaint),
      },
    };

    const measured: StepMeasurement[] = [];
    let checkpoint = loadMetrics;
    for (const step of steps) {
      await session.evaluate(RECORD);
      await session.evaluate(NEXT_FRAME);
      const before = checkpoint;
      try {
        await session.evaluate(`(async () => {\n${step.script}\n})()`);
      } catch (error) {
        throw new Error(`Step "${step.name}": ${error instanceof Error ? error.message : String(error)}`, { cause: error });
      }
      if (step.wait !== undefined && step.wait > 0) await wait(step.wait);
      const intervals = await session.evaluate<number[]>(STOP);
      const after = await session.metrics();
      measured.push({
        name: step.name,
        metrics: delta(before, after),
        frames: frameStats(Array.isArray(intervals) ? intervals : []),
      });
      checkpoint = after;
    }
    return { load, steps: measured };
  } finally {
    await cdp.send("Target.closeTarget", { targetId }).catch(() => undefined);
  }
};

/**
 * Open `url` in headless Chromium `runs` times, run the steps on every pass,
 * and answer the median of each number with the raw passes kept.
 */
export const measure = async (options: MeasureOptions): Promise<Measurement> => {
  if (typeof options.url !== "string" || options.url === "") throw new Error("measure needs a url");
  if (!Array.isArray(options.steps)) throw new Error("measure needs a steps list");
  const viewport: Viewport = {
    width: options.viewport?.width ?? 1280,
    height: options.viewport?.height ?? 720,
    deviceScaleFactor: options.viewport?.deviceScaleFactor ?? 1,
    mobile: options.viewport?.mobile ?? false,
  };
  const runs = Math.max(1, Math.round(options.runs ?? 3));
  const settle = Math.max(0, options.settle ?? 500);
  const timeout = Math.max(1000, options.timeout ?? 30000);
  const chromium = options.chromium ?? "chromium";
  const profile = await mkdtemp(join(tmpdir(), "light-perf-"));
  let launched: Launched | null = null;
  let cdp: Cdp | null = null;
  try {
    launched = await launch(chromium, profile, timeout);
    cdp = await Cdp.connect(launched.url);
    const raw: RunMeasurement[] = [];
    for (let run = 0; run < runs; run++) raw.push(await runOnce(cdp, options, viewport, settle, timeout, options.steps));
    const load: LoadMeasurement = {
      metrics: medianMetrics(raw.map((run) => run.load.metrics)),
      timing: {
        domContentLoaded: median(raw.map((run) => run.load.timing.domContentLoaded)),
        load: median(raw.map((run) => run.load.timing.load)),
        firstContentfulPaint: median(raw.map((run) => run.load.timing.firstContentfulPaint)),
      },
    };
    const steps = options.steps.map((step, index): StepMeasurement => ({
      name: step.name,
      metrics: medianMetrics(raw.map((run) => run.steps[index].metrics)),
      frames: medianFrames(raw.map((run) => run.steps[index].frames)),
    }));
    return { url: options.url, viewport, runs, load, steps, raw };
  } finally {
    if (cdp) {
      await cdp.send("Browser.close", {}).catch(() => undefined);
      cdp.close();
    }
    if (launched) await stop(launched.child);
    await rm(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }).catch(() => undefined);
  }
};
