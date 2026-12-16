// The plugin API's `fs` calls, answered for the runtime (runtime.ts dispatches by namespace): reads
// anywhere; writes and removes only inside a trusted session folder, never in the store or a `.git`
// folder; watches polled through the runtime's timers.
import { PreludePart } from "@lightstart/plugins/prelude.ts";
import { closeSync, openSync, readdirSync, readFileSync, realpathSync, statSync, unlinkSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, resolve, sep } from "node:path";
import { readAt, readWindow } from "@lightstart/workspace/window.ts";
import { realPath, writeAtomic } from "@lightstart/lib/fs.ts";
import { errorMessage } from "@lightstart/lib/json.ts";
import { log } from "@lightstart/lib/log.ts";
import type { JsRuntime } from "../runtime/runtime.ts";
import { HostAnswer } from "@lightstart/plugins/engine.ts";
import { Store } from "../services/store.ts";
import { answer, answerText, json, listText, num, objectText, str, strs } from "./values.ts";

/** The most of a file `text` reads. */
const TEXT_MAX = 8 * 1024 * 1024;

/** The most a window answers. Its lines are a JSON array, and a string past 4 MiB makes scriptc's
 * runtime grow a run whose move fails when the run spans two mappings, leaving the copy's
 * destination unmapped (SIGSEGV). 1.5 MiB leaves room for escaping that roughly doubles it. */
const WINDOW_BYTES_MAX = 1536 * 1024;

/** A path resolved past `..` and its parent's links, and why it is refused ("" when allowed). */
export class FsPath {
  readonly path: string;
  readonly why: string;

  constructor(path: string, why: string) {
    this.path = path;
    this.why = why;
  }
}

/** `path` made absolute, its `..` resolved, and its parent's links resolved (the file's own link is left as it is). */
const canonicalPath = (path: string): string => {
  const abs = resolve(path);
  const base = basename(abs);
  const tail: string[] = [];
  let cur = dirname(abs);
  let real = cur;
  while (true) {
    try {
      real = realpathSync(cur);
      break;
    } catch {
      const up = dirname(cur);
      if (up === cur) break;
      tail.push(basename(cur));
      cur = up;
    }
  }
  let parent = real;
  for (let i = tail.length - 1; i >= 0; i--) parent = join(parent, tail[i]);
  return join(parent, base);
};

/** `path` as a folder with all its links resolved. */
const canonicalFolder = (path: string): string => {
  const abs = resolve(path);
  try {
    return realpathSync(abs);
  } catch {
    return canonicalPath(abs);
  }
};

/** Whether `path` is `root` or inside it. */
const inside = (path: string, root: string): boolean => path === root || path.startsWith(root.endsWith(sep) ? root : root + sep);

/** Whether the user trusts folder `root` (without a store every folder is trusted). */
const trustedRoot = (rt: JsRuntime, root: string): boolean => {
  const s = rt.host.session;
  if (s.store === null) return s.trusted.peek();
  if (root === canonicalFolder(rt.host.conversation.folder)) return s.trusted.peek();
  return s.store.trusted(root);
};

/** Check `raw` for a write or remove: resolved, inside a trusted session folder, outside the store and any `.git` folder. */
export const checkPath = (rt: JsRuntime, raw: string, op: string): FsPath => {
  if (raw.length === 0) return new FsPath("", op + ": empty path");
  const path = canonicalPath(raw);
  const parts = path.split(sep);
  if (parts.includes(".git")) return new FsPath(path, op + ": inside a .git folder");
  const s = rt.host.session;
  const storeRoot = canonicalFolder(s.store !== null ? s.store.root : Store.defaultRoot());
  if (inside(path, storeRoot)) return new FsPath(path, op + ": inside the lightcode store");
  let root = "";
  for (const f of rt.host.conversation.folders) {
    const r = canonicalFolder(f);
    if (inside(path, r)) {
      root = r;
      break;
    }
  }
  if (root.length === 0) return new FsPath(path, op + ": outside the session's folders");
  if (!trustedRoot(rt, root)) return new FsPath(path, op + ": the folder is not trusted");
  return new FsPath(path, "");
};

/** Plugin call `name` with its arguments `a`, answered; null for a call of another namespace. */
export const answerFs = (rt: JsRuntime, name: string, a: unknown[]): HostAnswer | null => {
  switch (name) {
    case "fs.home":
      return answer(homedir());
    case "fs.env":
      return answer(process.env[str(a[0])] ?? "");
    case "fs.executable":
      return answer(process.execPath);
    case "fs.realpath":
      return answer(realPath(str(a[0])));
    case "fs.list": {
      const dir = str(a[0]);
      const out: string[] = [];
      let names: string[] = [];
      try {
        names = readdirSync(dir);
      } catch {
        return answerText("[]");
      }
      names.sort();
      for (const n of names)
        try {
          const st = statSync(join(dir, n));
          out.push(objectText(["name", "file", "size", "mtimeMs"], [json(n), json(st.isFile()), String(st.size), String(Math.floor(st.mtimeMs))]));
        } catch {
          continue;
        }
      return answerText(listText(out));
    }
    case "fs.stat":
      try {
        const st = statSync(str(a[0]));
        return answerText(objectText(["size", "mtimeMs"], [String(st.size), String(Math.floor(st.mtimeMs))]));
      } catch {
        return answer(null);
      }
    case "fs.read": {
      const start = Math.max(0, num(a[1]));
      const length = Math.max(0, num(a[2]));
      try {
        const fd = openSync(str(a[0]), "r");
        try {
          return answer(readAt(fd, start, length).toString("utf8"));
        } finally {
          closeSync(fd);
        }
      } catch {
        return answer("");
      }
    }
    case "fs.text":
      try {
        const path = str(a[0]);
        if (statSync(path).size > TEXT_MAX) return answer(null);
        return answer(readFileSync(path, "utf8"));
      } catch {
        return answer(null);
      }
    case "fs.window": {
      const w = readWindow(str(a[0]), num(a[1]), Math.min(Math.max(1, num(a[2])), WINDOW_BYTES_MAX), strs(a[3]));
      return answerText(objectText(["lines", "start", "end", "size"], [json(w.lines), String(w.start), String(w.end), String(w.size)]));
    }
    case "fs.write": {
      const p = checkPath(rt, str(a[0]), "fs.write");
      if (p.why.length > 0) {
        log("plugins: " + p.why);
        return answer(false);
      }
      try {
        writeAtomic(p.path, str(a[1]));
        return answer(true);
      } catch (err) {
        log("plugins: fs.write: " + errorMessage(err, "error"));
        return answer(false);
      }
    }
    case "fs.remove": {
      const p = checkPath(rt, str(a[0]), "fs.remove");
      if (p.why.length > 0) {
        log("plugins: " + p.why);
        return answer(false);
      }
      try {
        unlinkSync(p.path);
        return answer(true);
      } catch (err) {
        log("plugins: fs.remove: " + errorMessage(err, "error"));
        return answer(false);
      }
    }
    case "fs.watch": {
      const owner = str(a[0]);
      const path = str(a[1]);
      const fn = num(a[2]);
      if (fn < 0) {
        rt.unwatch(owner, num(a[3]));
        return answer(null);
      }
      return answer(rt.watch(owner, path, fn));
    }
  }
  return null;
};

/** The `fs` namespace of the plugin API, its JS side: the calls these answers take. */
export const NAMESPACE_FS = new PreludePart("fs", `        home: () => call("fs.home"),
        env: (name) => call("fs.env", String(name)),
        executable: () => call("fs.executable"),
        realpath: (path) => call("fs.realpath", String(path)),
        list: (dir) => call("fs.list", String(dir)),
        stat: (path) => call("fs.stat", String(path)),
        read: (path, start, length) => call("fs.read", String(path), Number(start ?? 0), Number(length ?? 0)),
        text: (path) => call("fs.text", String(path)),
        window: (path, before, maxBytes, skip) => call("fs.window", String(path), Number(before ?? -1), Number(maxBytes ?? 4194304), Array.from(skip ?? [], String)),
        write: (path, text) => call("fs.write", String(path), String(text ?? "")),
        remove: (path) => call("fs.remove", String(path)),
        watch: (path, listener) => {
          const h = call("fs.watch", id, String(path), fn(() => { listener(); }));
          return Object.freeze({ stop: () => { call("fs.watch", id, String(path), -1, Number(h)); } });
        },
`);
