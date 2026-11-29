/**
 * @file The ETag stamps, in SQLite so every worker thread reads one truth:
 * `_backend_stamps` holds a counter per model and a version row, bumped inside
 * the write transaction, and `_backend_meta` holds the epoch every backend on
 * the file shares. A connection caches the counters and reloads them only when
 * `PRAGMA data_version` changed (another connection committed) or it wrote
 * itself.
 */

import { randomBytes } from "node:crypto";
import type { SqlDatabase } from "@lightstart/sqlite";

import type { StampCache } from "../index.ts";

const VERSION_ROW = "$version";

const stampTables = (db: SqlDatabase): void => {
  db.exec("CREATE TABLE IF NOT EXISTS _backend_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)");
  db.exec("CREATE TABLE IF NOT EXISTS _backend_stamps (model TEXT PRIMARY KEY, n INTEGER NOT NULL)");
  db.prepare("INSERT OR IGNORE INTO _backend_meta (key, value) VALUES ('epoch', ?)").run([randomBytes(6).toString("hex")]);
};

/** Open the stamp cache for one connection: the shared epoch and a lazily reloaded counter map. */
export const openStamps = (db: SqlDatabase): StampCache => {
  stampTables(db);
  const meta = db.prepare("SELECT value FROM _backend_meta WHERE key = 'epoch'").get();
  if (meta === null) throw new Error("the backend has no epoch");
  const epoch = String(meta["value"]);
  let seen = -1;
  let stale = true;
  let version = 0;
  let counters = new Map<string, number>();
  const refresh = (): void => {
    const dataVersionRow = db.prepare("PRAGMA data_version").get();
    const dataVersion = Number(dataVersionRow?.["data_version"]);
    if (!stale && dataVersion === seen) return;
    seen = dataVersion;
    stale = false;
    version = 0;
    counters = new Map();
    for (const row of db.prepare("SELECT model, n FROM _backend_stamps").all()) {
      const n = Number(row["n"]);
      if (String(row["model"]) === VERSION_ROW) version = n;
      else counters.set(String(row["model"]), n);
    }
  };
  return {
    epoch,
    refresh,
    mark() {
      stale = true;
    },
    version() {
      refresh();
      return version;
    },
    stamp(reads = []) {
      refresh();
      const counts = reads.length === 0 ? String(version) : reads.map((model) => String(counters.get(model) ?? 0)).join(".");
      return `${epoch}-v${counts}`;
    },
  };
};

/** Bump one model's counter; call it inside the write transaction. */
export const bumpStamp = (db: SqlDatabase, model: string): void => {
  db.prepare("INSERT INTO _backend_stamps (model, n) VALUES (?, 1) ON CONFLICT(model) DO UPDATE SET n = n + 1").run([model]);
};

/** Bump the version row; call it inside the same write transaction. */
export const bumpVersion = (db: SqlDatabase): void => {
  db.prepare("INSERT INTO _backend_stamps (model, n) VALUES (?, 1) ON CONFLICT(model) DO UPDATE SET n = n + 1").run([VERSION_ROW]);
};

export default { bumpStamp, bumpVersion, openStamps };
