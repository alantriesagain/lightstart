/**
 * @file The commit notice a worker sends its siblings: a `BroadcastChannel`
 * named after the database file carries `{ type: "committed", models }`, and
 * every other backend on the file re-runs its own live subscriptions for those
 * models. The channel comes from `node:worker_threads`, which both node and a
 * scriptc binary provide; `:memory:` databases have no siblings.
 */

import { resolve } from "node:path";
import { BroadcastChannel } from "node:worker_threads";
import type { SqlDatabase } from "@lightstart/sqlite";

import type { BroadcastBus } from "../index.ts";

/** The commit bus for `database`, or null for `:memory:` and drivers with no path. */
export const openBroadcast = (database: SqlDatabase, deliver: (models: Set<string>) => void): BroadcastBus | null => {
  const path = typeof database?.path === "string" ? database.path : "";
  if (path === "" || path === ":memory:") return null;
  const channel = new BroadcastChannel(`light:${resolve(path)}`);
  channel.onmessage = (event: { data: unknown }): void => {
    const message = event.data as { type?: unknown; models?: unknown } | null;
    if (message === null || typeof message !== "object" || message.type !== "committed" || !Array.isArray(message.models)) return;
    const list = message.models as unknown[];
    const models = new Set<string>();
    for (const model of list) models.add(String(model));
    deliver(models);
  };
  if (typeof channel.unref === "function") channel.unref();
  return {
    post(models: Set<string>) {
      if (models.size === 0) return;
      channel.postMessage({ type: "committed", models: [...models] });
    },
    close() {
      channel.close();
    },
  };
};

export default { openBroadcast };
