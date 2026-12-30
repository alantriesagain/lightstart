/**
 * @file Finds Lean, prepares the library once, and checks a generated file. A
 * proof counts only when Lean accepts it on its three standard axioms.
 */

import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, delimiter, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

/** The Lean this version of the tool is made for; a proof is checked by no other. */
export const LEAN_VERSION = "4.37.1";

const AXIOMS = new Set(["propext", "Classical.choice", "Quot.sound"]);

const library = fileURLToPath(new URL("./Prove.lean", import.meta.url));

/** How to start Lean. */
export interface Lean {
  command: string;
  before: string[];
}

interface Ran {
  code: number | null;
  out: string;
}

const start = (command: string, args: string[], options: { cwd?: string; path?: string; timeout?: number } = {}): Promise<Ran> =>
  new Promise((resolve) => {
    const child = spawn(command, args, { cwd: options.cwd, timeout: options.timeout ?? 120000, env: options.path === undefined ? process.env : { ...process.env, LEAN_PATH: options.path }, stdio: ["ignore", "pipe", "pipe"] });
    let out = "";
    child.stdout.on("data", (part: Buffer) => (out += part.toString()));
    child.stderr.on("data", (part: Buffer) => (out += part.toString()));
    child.on("error", () => resolve({ code: null, out }));
    child.on("close", (code) => resolve({ code, out }));
  });

/** Finds Lean at the version this tool needs, or null. `LIGHT_LEAN` names one. */
export const findLean = async (): Promise<Lean | null> => {
  const named = process.env["LIGHT_LEAN"];
  const onPath = (process.env["PATH"] ?? "").split(delimiter).filter(Boolean).map((dir) => join(dir, "lean"));
  for (const command of named === undefined ? [...onPath, join(homedir(), ".elan", "bin", "lean")] : [named]) {
    if (!existsSync(command)) continue;
    for (const before of [[`+leanprover/lean4:v${LEAN_VERSION}`], []]) {
      const { code, out } = await start(command, [...before, "--version"]);
      if (code === 0 && out.includes(`version ${LEAN_VERSION}`)) return { command, before };
    }
  }
  return null;
};

const cacheRoot = (): string => process.env["LIGHT_PROVE_CACHE"] ?? join(process.env["XDG_CACHE_HOME"] ?? join(homedir(), ".cache"), "lightstart", "prove");

/** Stands for the version of Lean and the library: a proof checked under one key may not hold under another. */
export const libraryKey = (): string => createHash("sha256").update(LEAN_VERSION).update(readFileSync(library)).digest("hex").slice(0, 16);

const DAY = 86400000;

/** Removes the folders of runs that were stopped before they could remove their own. */
const sweep = (root: string): void => {
  for (const name of readdirSync(root)) if (name.startsWith("run-") && Date.now() - statSync(join(root, name)).mtimeMs > DAY) rmSync(join(root, name), { recursive: true, force: true });
};

/** The folder that holds the compiled library, compiling it the first time. */
export const prepareLibrary = async (lean: Lean): Promise<string> => {
  const folder = join(cacheRoot(), libraryKey());
  const compiled = join(folder, "Prove.olean");
  if (existsSync(compiled)) return folder;
  mkdirSync(folder, { recursive: true });
  sweep(cacheRoot());
  const own = join(folder, `Prove.${String(process.pid)}.olean`);
  const { code, out } = await start(lean.command, [...lean.before, "-o", own, basename(library)], { cwd: dirname(library) });
  if (code !== 0) throw new Error(`the Lean library did not compile:\n${out}`);
  renameSync(own, compiled);
  return folder;
};

/** A part of a proof Lean could not finish: what it is for, and its place. */
export interface Gap {
  goal: string;
  at: number;
}

/** What Lean said about each proof, by its name in the file. */
export interface Checked {
  proven: Set<string>;
  gaps: Map<string, Gap[]>;
  trouble: string[];
  /** Whether Lean ran out of time before it had checked them all. */
  stopped: boolean;
}

/** Checks `text`, whose proofs are `names`. What Lean had proven when it ran out of time still counts. */
export const checkLean = async (lean: Lean, text: string, names: string[]): Promise<Checked> => {
  const path = await prepareLibrary(lean);
  mkdirSync(cacheRoot(), { recursive: true });
  const folder = mkdtempSync(join(cacheRoot(), "run-"));
  try {
    writeFileSync(join(folder, "Unit.lean"), text);
    const { code, out } = await start(lean.command, [...lean.before, "--json", "Unit.lean"], { cwd: folder, path });
    const checked: Checked = { proven: new Set(), gaps: new Map(names.map((name) => [name, []])), trouble: [], stopped: code === null };
    for (const line of out.split("\n").filter(Boolean)) {
      let message: { severity?: string; data?: string };
      try {
        message = JSON.parse(line) as { severity?: string; data?: string };
      } catch {
        if (code !== null) checked.trouble.push(line);
        continue;
      }
      const data = message.data ?? "";
      const gap = /^unproven (\S+) (\w+) (\d+)/.exec(data);
      const axioms = /^'(\S+)' (?:depends on axioms: \[([^\]]*)\]|does not depend on any axioms)/.exec(data);
      if (gap !== null) checked.gaps.get(gap[1] ?? "")?.push({ goal: gap[2] ?? "", at: Number(gap[3]) });
      else if (axioms !== null) {
        const used = (axioms[2] ?? "").split(",").map((name) => name.trim()).filter(Boolean);
        if (used.every((name) => AXIOMS.has(name))) checked.proven.add(axioms[1] ?? "");
      } else if (message.severity === "error") checked.trouble.push(data);
    }
    if (checked.trouble.length > 0) checked.proven.clear();
    for (const [name, gaps] of checked.gaps) if (gaps.length > 0) checked.proven.delete(name);
    return checked;
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
};
