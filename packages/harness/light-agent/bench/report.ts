// The benchmark's table: one row per agent and model (runs, passed, the mean time to the first
// token and in all, the mean calls and those that failed, the mean tokens and the diagnosis the
// stream gave: the first request's input, the requests, the share compacted, the peak context, the
// cost computed from the prices and the cost the agent reported), then which tasks each passed,
// then, for each model more than one agent ran, a paired table with the pass rate each agent
// reached and its difference from the baseline's (the light agent when it ran, else the first agent).
import { RunResult } from "./runner.ts";

const pad = (s: string, n: number): string => (s.length >= n ? s : s + " ".repeat(n - s.length));
const mean = (xs: number[]): number => (xs.length === 0 ? 0 : xs.reduce((a, b) => a + b, 0) / xs.length);
const seconds = (ms: number): string => (ms / 1000).toFixed(1) + " s";
const label = (r: RunResult): string => (r.model.length > 0 ? r.model : "(default)");
const points = (x: number): string => (x > 0 ? "+" : "") + (x * 100).toFixed(1) + "%";
const rate = (passed: number, runs: number): number => (runs === 0 ? 0 : passed / runs);
const ratio = (passed: number, runs: number): string => String(passed) + "/" + String(runs);
/** The runs that got to the prompt: a setup failure is no result of the agent's. */
const scored = (rs: RunResult[]): RunResult[] => rs.filter((r) => !r.setupFailed);

/** The agents in a consistent order: the light agent first when it ran, then the others by name. */
const agentOrder = (agents: string[]): string[] => {
  const names = agents.slice().sort();
  return names.includes("light-agent") ? ["light-agent", ...names.filter((a) => a !== "light-agent")] : names;
};

/** Two runs of one task and repeat, one for each arm. */
class PairedRun {
  readonly a: RunResult;
  readonly b: RunResult;

  constructor(a: RunResult, b: RunResult) {
    this.a = a;
    this.b = b;
  }
}

const sorted = (xs: number[]): number[] => xs.slice().sort((a, b) => a - b);

/** The median of `xs` (0 when empty). */
const median = (xs: number[]): number => {
  if (xs.length === 0) return 0;
  const s = sorted(xs);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 === 0 ? (s[mid - 1] + s[mid]) / 2 : s[mid];
};

const quantile = (xs: number[], q: number): number => {
  if (xs.length === 0) return 0;
  const s = sorted(xs);
  const pos = (s.length - 1) * q;
  const base = Math.floor(pos);
  const rest = pos - base;
  return s[base] + (s[Math.min(base + 1, s.length - 1)] - s[base]) * rest;
};

/** The interquartile range of `xs` (75th less 25th percentile). */
const iqr = (xs: number[]): number => quantile(xs, 0.75) - quantile(xs, 0.25);

/** A deterministic PRNG (mulberry32), so a report's intervals do not move between reads. */
const seeded = (seed: number): (() => number) => {
  let a = seed >>> 0;
  return (): number => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

/** The 2.5th and 97.5th percentiles of the statistic `stat` over 2000 paired resamples, and its point estimate. */
const bootstrap = (as: number[], bs: number[], stat: (a: number[], b: number[]) => number, seed: number): { lo: number; hi: number; mid: number } => {
  const rand = seeded(seed);
  const n = as.length;
  const diffs: number[] = [];
  for (let round = 0; round < 2000; round++) {
    const ra: number[] = [];
    const rb: number[] = [];
    for (let i = 0; i < n; i++) {
      const at = Math.floor(rand() * n);
      ra.push(as[at]);
      rb.push(bs[at]);
    }
    diffs.push(stat(ra, rb));
  }
  const mid = stat(as, bs);
  return { lo: quantile(diffs, 0.025), hi: quantile(diffs, 0.975), mid: mid };
};

const meanOf = (xs: number[]): number => (xs.length === 0 ? 0 : xs.reduce((a, b) => a + b, 0) / xs.length);

/** The metrics the paired statistics compare, their unit and whether less is better; solved is a rate, the only larger-is-better one. */
const STAT_METRICS: string[][] = [
  ["solved", "points", "high"],
  ["turns", "count", "low"],
  ["tool calls", "count", "low"],
  ["tokens in", "tokens", "low"],
  ["tokens out", "tokens", "low"],
  ["cost", "usd", "low"],
  ["wall time", "ms", "low"],
  ["tool time", "ms", "low"],
];

/** A run's value for a metric (below 0: unknown; solved is always known). */
const statValue = (metric: string, r: RunResult): number => {
  if (metric === "solved") return r.passed ? 1 : 0;
  if (metric === "turns") return r.requests;
  if (metric === "tool calls") return r.calls;
  if (metric === "tokens in") return r.inputTokens;
  if (metric === "tokens out") return r.outputTokens;
  if (metric === "cost") return r.computedCostUsd >= 0 ? r.computedCostUsd : r.costUsd;
  if (metric === "wall time") return r.ms;
  if (metric === "tool time") return r.toolMs;
  return -1;
};

const formatStat = (unit: string, x: number): string => {
  if (unit === "points") return (x * 100).toFixed(1) + " pts";
  if (unit === "usd") return "$" + x.toFixed(4);
  if (unit === "ms") return (x / 1000).toFixed(1) + " s";
  if (unit === "tokens") return x.toFixed(0);
  return x.toFixed(1);
};

/** The runs of `a` and `b` paired by task and repeat, each task's k-th run of one with the k-th of the other. */
const pairRuns = (runs: RunResult[], a: string, b: string): PairedRun[] => {
  const pairs: PairedRun[] = [];
  const tasks: string[] = [];
  for (const r of runs) if (!tasks.includes(r.task)) tasks.push(r.task);
  for (const task of tasks) {
    const as = runs.filter((r) => r.agent === a && r.task === task);
    const bs = runs.filter((r) => r.agent === b && r.task === task);
    const n = Math.min(as.length, bs.length);
    for (let i = 0; i < n; i++) pairs.push(new PairedRun(as[i], bs[i]));
  }
  return pairs;
};

/** The paired statistics of two arms: solved rates and each metric's medians and IQR, with a bootstrap CI of the median difference and a verdict. */
const pairedStatistics = (runs: RunResult[], a: string, b: string): string[] => {
  const pairs = pairRuns(runs, a, b);
  const lines: string[] = [];
  lines.push("| metric | " + a + " | " + b + " | difference (95% CI) | verdict |");
  lines.push("|---|---|---|---|---|");
  for (let m = 0; m < STAT_METRICS.length; m++) {
    const name = STAT_METRICS[m][0];
    const unit = STAT_METRICS[m][1];
    const high = STAT_METRICS[m][2] === "high";
    const as: number[] = [];
    const bs: number[] = [];
    for (const p of pairs) {
      const av = statValue(name, p.a);
      const bv = statValue(name, p.b);
      if (av < 0 || bv < 0) continue;
      as.push(av);
      bs.push(bv);
    }
    if (as.length === 0) continue;
    const stat = name === "solved" ? (x: number[], y: number[]): number => meanOf(x) - meanOf(y) : (x: number[], y: number[]): number => median(x) - median(y);
    const b0 = bootstrap(as, bs, stat, 20261212 + m);
    const verdict =
      b0.lo <= 0 && b0.hi >= 0
        ? "no difference shown"
        : (b0.mid > 0) === high
          ? a + " is better than " + b + " by " + formatStat(unit, Math.abs(b0.mid))
          : b + " is better than " + a + " by " + formatStat(unit, Math.abs(b0.mid));
    const cell = (xs: number[]): string => formatStat(unit, median(xs)) + " [" + formatStat(unit, iqr(xs)) + "]";
    lines.push(
      "| " +
        name +
        " | " +
        cell(as) +
        " | " +
        cell(bs) +
        " | " +
        formatStat(unit, b0.mid) +
        " (" +
        formatStat(unit, b0.lo) +
        " to " +
        formatStat(unit, b0.hi) +
        ") | " +
        verdict +
        " |",
    );
  }
  return lines;
};

/** The results as a markdown table and a matrix of tasks, then a paired table per shared model. */
export const reportText = (results: RunResult[]): string => {
  const groups: string[] = [];
  for (const r of results) {
    const g = r.agent + " " + (r.model.length > 0 ? r.model : "(default)") + (r.effort.length > 0 ? " " + r.effort : "");
    if (!groups.includes(g)) groups.push(g);
  }
  const of = (g: string): RunResult[] => results.filter((r) => r.agent + " " + (r.model.length > 0 ? r.model : "(default)") + (r.effort.length > 0 ? " " + r.effort : "") === g);
  const known = (rs: RunResult[], pick: (r: RunResult) => number): number[] => rs.map(pick).filter((n) => n >= 0);
  const meanOf = (rs: RunResult[], pick: (r: RunResult) => number): string => {
    const xs = known(rs, pick);
    return xs.length > 0 ? mean(xs).toFixed(1) : "-";
  };
  const costOf = (rs: RunResult[], pick: (r: RunResult) => number): string => {
    const xs = known(rs, pick);
    return xs.length === rs.length && xs.length > 0 ? "$" + xs.reduce((a, b) => a + b, 0).toFixed(4) : "-";
  };
  const lines: string[] = [];
  lines.push("| agent and model | passed | setup failures | first token | time | calls | failed calls | tokens in | tokens out | first input | requests | compacted | peak context | cost | agent cost |");
  lines.push("|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|");
  for (const g of groups) {
    const rs = of(g);
    const real = scored(rs);
    const passed = real.filter((r) => r.passed).length;
    const first = real.filter((r) => r.firstTokenMs >= 0).map((r) => r.firstTokenMs);
    lines.push(
      "| " + [g, ratio(passed, real.length), String(rs.length - real.length), first.length > 0 ? seconds(mean(first)) : "-", seconds(mean(real.map((r) => r.ms))), mean(real.map((r) => r.calls)).toFixed(1), mean(real.map((r) => r.failedCalls)).toFixed(1), Math.round(mean(real.map((r) => r.inputTokens))).toString(), Math.round(mean(real.map((r) => r.outputTokens))).toString(), meanOf(real, (r) => r.firstInputTokens), meanOf(real, (r) => r.requests), meanOf(real, (r) => r.compacted), meanOf(real, (r) => r.peakContext), costOf(real, (r) => r.computedCostUsd), costOf(real, (r) => r.costUsd)].join(" | ") + " |",
    );
  }
  const tasks: string[] = [];
  for (const r of results) if (!tasks.includes(r.task)) tasks.push(r.task);
  lines.push("");
  lines.push("| task | " + groups.join(" | ") + " |");
  lines.push("|---|" + groups.map(() => "---").join("|") + "|");
  for (const t of tasks) {
    const cells = groups.map((g) => {
      const rs = scored(of(g)).filter((r) => r.task === t);
      return rs.length === 0 ? "" : ratio(rs.filter((r) => r.passed).length, rs.length);
    });
    lines.push("| " + pad(t, 1) + " | " + cells.join(" | ") + " |");
  }
  // A paired table for every model more than one agent ran.
  const models: string[] = [];
  for (const r of results) if (!models.includes(label(r))) models.push(label(r));
  for (const model of models) {
    const runs = scored(results.filter((r) => label(r) === model));
    const agents = agentOrder(runs.map((r) => r.agent).filter((a, i, all) => all.indexOf(a) === i));
    if (agents.length < 2) continue;
    const baseline = agents[0];
    const others = agents.filter((a) => a !== baseline);
    lines.push("");
    lines.push("### " + model + " (baseline: " + baseline + ")");
    lines.push("| task | " + agents.join(" | ") + " | " + others.map((a) => a + " - " + baseline).join(" | ") + " |");
    lines.push("|---|" + agents.map(() => "---").join("|") + "|" + others.map(() => "---").join("|") + "|");
    const cell = (agent: string, task: string): string => {
      const rs = runs.filter((r) => r.agent === agent && r.task === task);
      return rs.length === 0 ? "" : ratio(rs.filter((r) => r.passed).length, rs.length);
    };
    const diff = (agent: string, task: string): string => {
      const rs = runs.filter((r) => r.agent === agent && r.task === task);
      const base = runs.filter((r) => r.agent === baseline && r.task === task);
      if (rs.length === 0 || base.length === 0) return "";
      return points(rate(rs.filter((r) => r.passed).length, rs.length) - rate(base.filter((r) => r.passed).length, base.length));
    };
    const inModel: string[] = [];
    for (const r of runs) if (!inModel.includes(r.task)) inModel.push(r.task);
    for (const t of inModel) lines.push("| " + pad(t, 1) + " | " + agents.map((a) => cell(a, t)).join(" | ") + " | " + others.map((a) => diff(a, t)).join(" | ") + " |");
    const total = (agent: string): RunResult[] => runs.filter((r) => r.agent === agent);
    const totalCell = (agent: string): string => {
      const rs = total(agent);
      return rs.length === 0 ? "" : ratio(rs.filter((r) => r.passed).length, rs.length);
    };
    const totalDiff = (agent: string): string => {
      const rs = total(agent);
      const base = total(baseline);
      if (rs.length === 0 || base.length === 0) return "";
      return points(rate(rs.filter((r) => r.passed).length, rs.length) - rate(base.filter((r) => r.passed).length, base.length));
    };
    lines.push("| total | " + agents.map(totalCell).join(" | ") + " | " + others.map(totalDiff).join(" | ") + " |");
    // The same arms' paired statistics: paired by task and repeat, a bootstrap CI of each difference.
    for (const other of others) {
      lines.push("");
      lines.push("### Statistics: " + model + ", " + baseline + " against " + other);
      for (const line of pairedStatistics(runs, baseline, other)) lines.push(line);
    }
  }
  const failures = results.filter((r) => !r.passed);
  if (failures.length > 0) {
    lines.push("");
    lines.push("Failed runs:");
    for (const r of failures) {
      const why = (r.error.length > 0 ? r.error : r.checkOutput.split("\n")[0] ?? "").slice(0, 200);
      lines.push("- " + r.task + ", " + r.agent + " " + r.model + ": " + (r.setupFailed ? "setup failure: " + why : why));
    }
  }
  return lines.join("\n");
};
