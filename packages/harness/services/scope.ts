// Whether an agent's process is locked to the session's folders (ASSISTANT.md, Folders and
// access): the user's setting, the lock the operating system gives (bubblewrap on Linux,
// sandbox-exec on macOS) and the argv that runs a command under it. The setting is read from the
// user's own config.json alone, never from a project's .lightcode/config.json: an agent can edit
// its project, so a project could unlock it.
import { spawnSync } from "node:child_process";
import { existsSync, lstatSync, readdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { realPath } from "@lightstart/lib/fs.ts";
import { ScopeConfig, Store } from "./store.ts";
import { identity } from "../identity.ts";
export { ScopeConfig };

/** How a scoped process stands: locked under `how`, or not, with `why`. */
export interface ScopeState {
  locked: boolean;
  how: string;
  why: string;
  writable: string[];
  answers: string;
  rules: string[];
}

/**
 * The store's hub and peers folders: a scoped process must not read them, since the hub's and
 * peers daemon's state files hold their tokens (ASSISTANT.md, Folders and access).
 */
const hiddenPaths = (): string[] => {
  const root = Store.defaultRoot();
  return [join(root, "hub"), join(root, "peers")];
};

const BWRAP = "/usr/bin/bwrap";
const SANDBOX_EXEC = "/usr/bin/sandbox-exec";

/** A program on PATH, or "" (the common folders first, so a lock beside the system is found without a shell). */
const which = (name: string): string => {
  const dirs = (process.env["PATH"] ?? "").split(":").concat(["/usr/bin", "/bin", "/usr/local/bin"]);
  for (const dir of dirs) {
    if (dir.length === 0) continue;
    const path = join(dir, name);
    if (existsSync(path)) return path;
  }
  return "";
};

const bwrapPath = (): string => {
  if (existsSync(BWRAP)) return BWRAP;
  const found = which("bwrap");
  return found.length > 0 ? found : "bwrap";
};

/** The lock in use for this run: "bwrap", "sandbox-exec", or "" (none). Probed once. */
let lockOnce: string | null = null;

const probeLock = (): string => {
  if (process.platform === "darwin") return existsSync(SANDBOX_EXEC) ? "sandbox-exec" : "";
  const bwrap = bwrapPath();
  if (bwrap === "bwrap" && !existsSync(BWRAP) && which("bwrap").length === 0) return "";
  const run = spawnSync(bwrap, ["--ro-bind", "/", "/", "--dev", "/dev", "/bin/true"], { stdio: "ignore", timeout: 10000 });
  return run.status === 0 ? "bwrap" : "";
};

/** The lock the operating system gives, "bwrap" on Linux and "sandbox-exec" on macOS; "" when neither is available. */
export const lockOf = (): string => {
  if (lockOnce === null) lockOnce = probeLock();
  return lockOnce;
};

/** `path` with a leading `~` as the home folder, else as it is. */
const expand = (path: string, home: string): string => {
  if (path === "~") return home;
  return path.startsWith("~/") ? join(home, path.slice(2)) : path;
};

/** The runtime folder programs keep their sockets in: `$XDG_RUNTIME_DIR`, or on Linux `/run/user/<uid>` when it exists and the variable is unset. */
const runtimeDir = (): string => {
  const env = process.env["XDG_RUNTIME_DIR"] ?? "";
  if (env.length > 0) return env;
  if (process.platform !== "linux") return "";
  const path = "/run/user/" + String(process.getuid?.());
  return existsSync(path) ? path : "";
};

/**
 * The paths kept writable besides the session's folders, defaults first: the agents' own state
 * (never the rest of ~/.lightcode, whose config.json must stay out of an agent's reach), the tool
 * caches, the temp folders and git's own. Only those that exist are bound.
 */
const defaultSpecs = (home: string): string[] => [
  "~/.claude",
  "~/.claude.json",
  "~/.config/opencode",
  "~/.local/share/opencode",
  "~/.local/state/opencode",
  "~/" + identity.storeFolder + "/harness",
  "~/" + identity.storeFolder + "/logs",
  "~/.cache",
  "~/.npm",
  "~/.local/share/pnpm",
  "~/.cargo",
  "~/go",
  "~/.bun",
  "~/.deno",
  "~/.gradle",
  "~/.m2",
  "~/.config/gh",
  "~/Library/Caches",
  "/tmp",
  "/var/tmp",
  process.env["TMPDIR"] ?? "",
  runtimeDir(),
  "/private/tmp",
  "/private/var/folders",
  "~/.gitconfig",
  "~/.config/git",
].map((p) => expand(p, home));

/** The default writable paths that exist, their links resolved, each once. */
export const defaultWritable = (): string[] => {
  const out: string[] = [];
  for (const spec of defaultSpecs(homedir())) {
    if (spec.length === 0 || !existsSync(spec)) continue;
    const real = realPath(spec);
    if (!out.includes(real)) out.push(real);
  }
  return out;
};

/** `text` with every regex special escaped, for a profile's regex rule. */
const regexEscape = (text: string): string => text.replace(/[\\^$.|?*+()[\]{}]/g, "\\$&");

/**
 * The home folder kept writable for new files at its top (Claude Code writes ~/.claude.json
 * through a temp file beside it and renames it over), with every entry already there mounted
 * read-only again except ~/.claude.json and what `kept` binds writable after it. A link is left as
 * it is: what it points to is read-only already, unless bound writable.
 */
const homeArgs = (kept: string[]): string[] => {
  const home = realPath(homedir());
  if (kept.includes(home)) return [];
  const args = ["--bind", home, home];
  let names: string[] = [];
  try {
    names = readdirSync(home);
  } catch {
    names = [];
  }
  for (const name of names.sort()) {
    if (name === ".claude.json") continue;
    const path = join(home, name);
    if (kept.includes(path)) continue;
    let link = false;
    try {
      link = lstatSync(path).isSymbolicLink();
    } catch {
      continue;
    }
    if (link) continue;
    args.push("--ro-bind", path, path);
  }
  return args;
};

/** The macOS profile: everything allowed, writes only under the folders and writable paths, plus what a process needs; the hub and peers folders are hidden. */
export const profileText = (folders: string[], writable: string[], hidden: string[] = hiddenPaths()): string => {
  const lines = ["(version 1)", "(allow default)"];
  for (const path of hidden) lines.push("(deny file-read* (subpath " + JSON.stringify(realPath(path)) + "))");
  lines.push("(deny file-write*)", "(allow file-write*");
  for (const path of folders.concat(writable)) {
    if (path.length === 0) continue;
    lines.push("  (subpath " + JSON.stringify(realPath(path)) + ")");
  }
  // The lock covers file writes, not devices: a device node (a serial port, /dev/null) stays writable.
  lines.push('  (subpath "/dev")');
  // Claude Code rewrites ~/.claude.json through a temp file beside it, renamed over it.
  lines.push("  (regex #\"^" + regexEscape(realPath(homedir())) + "/\\.claude\\.json\"))");
  return lines.join("\n") + "\n";
};

/** The user's scope setting: the store's own config.json, never a project's .lightcode/config.json (a project cannot unlock the agent). */
export const scopeSettingOf = (store: Store | null): ScopeConfig => (store !== null ? store.readConfig().scope : new ScopeConfig());

export class Scope {
  readonly setting: ScopeConfig;

  constructor(setting: ScopeConfig) {
    this.setting = setting;
  }

  /** The writable paths besides the session's folders: the user's `writable`, then `defaultWritable`. */
  writable(): string[] {
    const home = homedir();
    const out: string[] = [];
    for (const spec of this.setting.writable) {
      const path = expand(spec, home);
      if (path.length === 0 || !existsSync(path)) continue;
      const real = realPath(path);
      if (!out.includes(real)) out.push(real);
    }
    for (const path of defaultWritable()) if (!out.includes(path)) out.push(path);
    return out;
  }

  state(): ScopeState {
    const writable = this.writable();
    const answers = this.setting.answers;
    const rules = this.setting.rules;
    if (this.setting.mode !== "on") return { locked: false, how: "", why: "scope is off in config.json", writable: writable, answers: answers, rules: rules };
    const how = lockOf();
    if (how === "") return { locked: false, how: "", why: process.platform === "darwin" ? "sandbox-exec is not installed" : "bwrap is not installed", writable: writable, answers: answers, rules: rules };
    return { locked: true, how: how, why: "", writable: writable, answers: answers, rules: rules };
  }

  /** `argv` wrapped so it may write only inside `folders` and the writable paths; unchanged when the setting is off or no lock is available. */
  wrap(argv: string[], folders: string[], cwd = ""): string[] {
    if (this.setting.mode !== "on") return argv;
    const how = lockOf();
    if (how === "") return argv;
    const writable = this.writable();
    const hidden = hiddenPaths();
    if (how === "sandbox-exec") return [SANDBOX_EXEC, "-p", profileText(folders, writable, hidden)].concat(argv);
    // The lock covers file writes, not devices: the host's /dev is bound as it is, so USB, serial,
    // KVM and the GPU keep working under the user's own permissions. The default writable paths are
    // not under /dev and /dev/shm is not bound apart, so this mount composes with the ones after it.
    const args = [bwrapPath(), "--ro-bind", "/", "/", "--dev-bind", "/dev", "/dev", "--proc", "/proc"];
    const kept: string[] = [];
    for (const path of folders.concat(writable)) if (path.length > 0) kept.push(realPath(path));
    for (const arg of homeArgs(kept)) args.push(arg);
    const bound: string[] = [];
    for (const folder of folders.concat(writable)) {
      if (folder.length === 0) continue;
      const real = realPath(folder);
      if (bound.includes(real)) continue;
      bound.push(real);
      args.push("--bind", real, real);
    }
    // The store's hub and peers folders are empty inside the lock, after every other mount.
    for (const path of hidden) {
      if (!existsSync(path)) continue;
      const real = realPath(path);
      if (bound.includes(real)) continue;
      bound.push(real);
      args.push("--tmpfs", real);
    }
    args.push("--die-with-parent");
    if (cwd.length > 0) args.push("--chdir", realPath(cwd));
    args.push("--");
    return args.concat(argv);
  }
}
