// The hub's workers as ACP entries (REMOTE.md, "Coordination"): each online worker offers one entry
// per agent it can run, with no command, so the worker's lightcode serves it with --serve-agent.
// This file has no runtime dependency on the plugin's other modules, so a test can read it alone.

import type { Entry } from "./agents.ts";

/** The id lightcode's own agent had before it became the light agent, as old workers still report it. */
const agentId = (id: string): string => {
  if (id === "harness") return "light-agent";
  if (id.startsWith("harness@")) return "light-agent@" + id.slice("harness@".length);
  if (id.startsWith("harness:")) return "light-agent:" + id.slice("harness:".length);
  return id;
};

/** The agents a worker said it can run: claude and opencode when installed and logged in, the light agent when it has a provider. */
export const runnableOf = (w: harness.Worker): string[] => {
  const out: string[] = [];
  for (const a of w.agents) {
    const id = agentId(a.id);
    if ((id === "claude" || id === "opencode") && a.login && !out.includes(id)) out.push(id);
  }
  if (w.providers.length > 0) out.push("light-agent");
  return out;
};

const AGENT_NAMES: Record<string, string> = { claude: "Claude Code", opencode: "opencode", "light-agent": "light agent" };

/**
 * The entries the hub's online workers offer, by their id: `<agent>@<worker name or id>` for each
 * agent a worker can run (`device` is the worker's id, `serves` the agent; no command, so the
 * worker's lightcode serves it with `--serve-agent`). A worker name two workers share gives way to
 * the device id, so an id stays unique; an id config.json names is left to config.json.
 */
export const generatedOf = (workers: harness.Worker[], configIds: string[]): Record<string, Entry> => {
  const out: Record<string, Entry> = {};
  const names: Record<string, number> = {};
  for (const w of workers) {
    if (!w.online) continue;
    const base = w.name.length > 0 ? w.name : w.id;
    names[base] = (names[base] ?? 0) + 1;
  }
  for (const w of workers) {
    if (!w.online) continue;
    const base = w.name.length > 0 ? w.name : w.id;
    const label = (names[base] ?? 0) > 1 ? w.id : base;
    for (const agent of runnableOf(w)) {
      const id = agent + "@" + label;
      if (configIds.includes(id)) continue;
      out[id] = {
        name: (AGENT_NAMES[agent] ?? agent) + " on " + label,
        command: [],
        sessions: [],
        tools: [],
        skills: [],
        forget: [],
        midTurn: agent !== "claude",
        own: agent === "light-agent",
        device: w.id,
        serves: agent,
      };
    }
  }
  return out;
};
