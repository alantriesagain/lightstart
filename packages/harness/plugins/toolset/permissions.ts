// The session's permission rules, in Claude Code's syntax, as the toolset plugin reads them: the
// user's config.json with the trusted project's ask and deny rules added (api.harness.info's
// effective.permissions). A deny rule refuses a call, an allow rule lets it run, and a call no rule
// names is put to the user. Read covers Grep, Glob and LS; Edit covers Write; `Bash(<pattern>)` is a
// glob over each simple command; `Read(<path>)` and `Edit(<path>)` are gitignore-style paths (a
// folder covers itself and what is in it, a bare name matches at any depth). The plugin also uses
// these to decide a path outside the session's folders: it runs only when an allow rule names it.

export interface Rules {
  allow: string[];
  ask: string[];
  deny: string[];
}

class Rule {
  readonly text: string;
  readonly tool: string;
  readonly specifier: string;

  constructor(text: string, tool: string, specifier: string) {
    this.text = text;
    this.tool = tool;
    this.specifier = specifier;
  }
}

const parse = (list: string[]): Rule[] => {
  const out: Rule[] = [];
  for (const raw of list) {
    const text = raw.trim();
    const m = /^([A-Za-z0-9_-]+)(?:\((.*)\))?$/.exec(text);
    if (m === null) continue;
    out.push(new Rule(text, m[1], m[2] ?? ""));
  }
  return out;
};

const special = (c: string): string => (/[.+^$()|\\]/.test(c) ? "\\" + c : c);

const globToRegExp = (pattern: string): RegExp => {
  let out = "";
  let i = 0;
  let inClass = false;
  while (i < pattern.length) {
    const c = pattern[i];
    if (inClass) {
      if (c === "]") inClass = false;
      out += c === "\\" ? "\\\\" : c;
      i++;
      continue;
    }
    if (c === "[") {
      inClass = true;
      out += "[";
      i++;
      continue;
    }
    if (c === "*") {
      if (pattern[i + 1] === "*") {
        const slash = pattern[i + 2] === "/";
        out += slash ? "(?:.*/)?" : ".*";
        i += slash ? 3 : 2;
      } else {
        out += "[^/]*";
        i++;
      }
      continue;
    }
    if (c === "?") {
      out += "[^/]";
      i++;
      continue;
    }
    if (c === "{") {
      const close = pattern.indexOf("}", i);
      if (close > i) {
        out += "(?:" + pattern.slice(i + 1, close).split(",").map((alt) => alt.split("").map(special).join("")).join("|") + ")";
        i = close + 1;
        continue;
      }
    }
    out += special(c);
    i++;
  }
  return new RegExp("^" + out + "$");
};

/** `path` with its "." and ".." segments resolved, absolute paths kept absolute. */
export const normalize = (path: string): string => {
  const absolute = path.startsWith("/");
  const parts: string[] = [];
  for (const segment of path.split("/")) {
    if (segment.length === 0 || segment === ".") continue;
    if (segment === "..") {
      if (parts.length > 0 && parts[parts.length - 1] !== "..") parts.pop();
      else if (!absolute) parts.push("..");
    } else parts.push(segment);
  }
  return (absolute ? "/" : "") + parts.join("/");
};

/** `given` (absolute, `~/…`, or relative to `cwd`) as a normalized absolute path. */
export const resolvePath = (given: string, cwd: string, home: string): string => {
  if (given === "~") return normalize(home);
  if (given.startsWith("~/")) return normalize(home + "/" + given.slice(2));
  if (given.startsWith("/")) return normalize(given);
  return normalize(cwd + "/" + given);
};

/** Whether `path` is `folder` or inside it (both normalized absolute). */
export const inside = (path: string, folder: string): boolean => {
  if (folder.length === 0 || path.startsWith("~")) return false;
  const root = normalize(folder);
  const full = normalize(path);
  return full === root || full.startsWith(root === "/" ? "/" : root + "/");
};

/** `file` relative to `base` when it is inside it, null when it is not. */
const relativeUnder = (base: string, file: string): string | null => {
  const b = normalize(base);
  const f = normalize(file);
  if (f === b) return "";
  const prefix = b === "/" ? "/" : b + "/";
  return f.startsWith(prefix) ? f.slice(prefix.length) : null;
};

/** Whether `file` matches a path rule's pattern, the folder `cwd` and the home `home`. */
const pathMatches = (pattern: string, file: string, cwd: string, home: string): boolean => {
  let p = pattern.trim();
  let base = cwd;
  if (p.startsWith("~/")) {
    base = home;
    p = p.slice(2);
  } else if (p.startsWith("//")) {
    base = "/";
    p = p.slice(2);
  } else if (p.startsWith("/")) {
    base = "/";
    p = p.slice(1);
  } else if (p.startsWith("./")) p = p.slice(2);
  if (base.length === 0) return false;
  const rel = relativeUnder(base, file);
  if (rel === null) return false;
  if (p.endsWith("/")) {
    if (globToRegExp(p.slice(0, -1)).test(rel)) return true;
    p += "**";
  }
  const anyDepth = !p.includes("/");
  const re = globToRegExp(p);
  if (re.test(rel)) return true;
  if (globToRegExp(p + "/**").test(rel)) return true;
  if (anyDepth) for (const part of rel.split("/")) if (re.test(part)) return true;
  return false;
};

/** The simple commands of a shell line, split at `;`, `&&`, `||`, `|`, `&` and newlines outside quotes. */
const segmentsOf = (command: string): string[] => {
  const out: string[] = [];
  let current = "";
  let quote = "";
  for (let i = 0; i < command.length; i++) {
    const c = command[i];
    if (quote.length > 0) {
      current += c;
      if (c === quote) quote = "";
      continue;
    }
    if (c === "'" || c === '"' || c === "`") {
      quote = c;
      current += c;
      continue;
    }
    if (c === ";" || c === "|" || c === "&" || c === "\n") {
      out.push(current);
      current = "";
      continue;
    }
    current += c;
  }
  out.push(current);
  const kept: string[] = [];
  for (const s of out) if (s.trim().length > 0) kept.push(s.trim());
  return kept;
};

/** Whether a command's segment matches a Bash rule's pattern. */
const commandMatches = (pattern: string, segment: string): boolean => {
  const p = pattern.trim();
  if (p.endsWith(":*")) return segment.startsWith(p.slice(0, -2));
  let re = "";
  for (const c of p) re += c === "*" ? ".*" : /[.+?^$()|[\]{}\\]/.test(c) ? "\\" + c : c;
  if (p.endsWith(" *")) return new RegExp("^" + re + "$").test(segment) || segment === p.slice(0, -2);
  return new RegExp("^" + re + "$").test(segment);
};

const READS = ["Read", "Grep", "Glob", "LS"];
const EDITS = ["Edit", "Write"];

/** The path a call names, absolute ("" for a tool without one): a file's path, or Grep's, Glob's and LS's folder. */
export const pathOf = (tool: string, input: Record<string, unknown>, cwd: string, home: string): string => {
  const file = tool === "Read" || tool === "Write" || tool === "Edit" ? String(input["file_path"] ?? "") : String(input["path"] ?? "");
  if (file.length === 0) return tool === "Grep" || tool === "Glob" || tool === "LS" ? normalize(cwd) : "";
  return resolvePath(file, cwd, home);
};

const matches = (rule: Rule, tool: string, input: Record<string, unknown>, cwd: string, home: string): boolean => {
  if (rule.tool.startsWith("mcp__")) return rule.tool === tool || tool.startsWith(rule.tool + "__");
  const covers = rule.tool === tool || (rule.tool === "Read" && READS.includes(tool)) || (rule.tool === "Edit" && EDITS.includes(tool));
  if (!covers) return false;
  if (rule.specifier.length === 0 || rule.specifier === "*") return true;
  if (rule.tool === "Bash") {
    const command = String(input["command"] ?? "");
    for (const seg of segmentsOf(command)) if (commandMatches(rule.specifier, seg)) return true;
    return commandMatches(rule.specifier, command.trim());
  }
  if (rule.tool === "Read" || rule.tool === "Edit") {
    const file = pathOf(rule.tool, input, cwd, home);
    return file.length > 0 && pathMatches(rule.specifier, file, cwd, home);
  }
  return false;
};

/** What the rules decide for a call: "deny" for a deny rule, "allow" for an allow rule, "ask" for none (an ask rule is still a question). */
export const decide = (rules: Rules, tool: string, input: Record<string, unknown>, cwd: string, home: string): "allow" | "deny" | "ask" => {
  for (const r of parse(rules.deny)) if (matches(r, tool, input, cwd, home)) return "deny";
  for (const r of parse(rules.allow)) if (matches(r, tool, input, cwd, home)) return "allow";
  return "ask";
};
