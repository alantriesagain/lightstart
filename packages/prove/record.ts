/**
 * @file What Lean has proven, kept in a package's `proofs.json` and committed
 * with it. An entry holds the names and a hash of all a proof depends on: the
 * Lean written from the source, the library and the version of Lean. While
 * the hash is the same Lean would answer the same, so it is not asked again,
 * and a machine without Lean can tell what is still proven.
 */

import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, relative, sep } from "node:path";

/** The proofs recorded for one source file. */
export interface Recorded {
  hash: string;
  proven: string[];
}

/** The recorded proofs of the packages a run touches. */
export interface Records {
  /** The names proven for `source` when it had this `hash`. */
  read(source: string, hash: string): ReadonlySet<string>;
  write(source: string, recorded: Recorded): void;
  /** Writes each `proofs.json` that changed, without the sources that are gone. */
  save(): void;
}

/** The hash of what the proofs in `text` depend on; `library` stands for the library and the version of Lean. */
export const hashOf = (text: string, library: string): string => createHash("sha256").update(library).update(text).digest("hex").slice(0, 32);

const packageOf = (source: string): string => {
  for (let folder = dirname(source); ; folder = dirname(folder)) if (existsSync(join(folder, "package.json")) || dirname(folder) === folder) return folder;
};

const isRecorded = (value: unknown): value is Recorded => typeof value === "object" && value !== null && "hash" in value && typeof value.hash === "string" && "proven" in value && Array.isArray(value.proven) && value.proven.every((name) => typeof name === "string");

const load = (file: string): Map<string, Recorded> => {
  if (!existsSync(file)) return new Map();
  const found: unknown = JSON.parse(readFileSync(file, "utf8"));
  return new Map(Object.entries(typeof found === "object" && found !== null ? found : {}).filter((entry): entry is [string, Recorded] => isRecorded(entry[1])));
};

/** Opens the records; with `fresh`, none is believed and each is written again. */
export const openRecords = (fresh = false): Records => {
  const files = new Map<string, Map<string, Recorded>>();
  const changed = new Set<string>();
  const find = (source: string): { file: string; key: string; entries: Map<string, Recorded> } => {
    const folder = packageOf(source);
    const file = join(folder, "proofs.json");
    const entries = files.get(file) ?? load(file);
    files.set(file, entries);
    return { file, key: relative(folder, source).split(sep).join("/"), entries };
  };
  return {
    read(source, hash) {
      const { entries, key } = find(source);
      const own = entries.get(key);
      return new Set(!fresh && own?.hash === hash ? own.proven : []);
    },
    write(source, recorded) {
      const { file, key, entries } = find(source);
      if (JSON.stringify(entries.get(key)) === JSON.stringify(recorded)) return;
      if (recorded.proven.length === 0 && !entries.has(key)) return;
      if (recorded.proven.length === 0) entries.delete(key);
      else entries.set(key, recorded);
      changed.add(file);
    },
    save() {
      for (const file of changed) {
        const kept = [...(files.get(file) ?? [])].filter(([key]) => existsSync(join(dirname(file), key))).sort(([a], [b]) => (a < b ? -1 : 1));
        writeFileSync(file, `${JSON.stringify(Object.fromEntries(kept), null, 2)}\n`);
      }
      changed.clear();
    },
  };
};
