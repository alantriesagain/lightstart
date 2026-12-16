// lightcode's tool set served to an agent on another machine (REMOTE.md, "The tools"): Read, Write,
// Edit, Bash, BashOutput, BashStop, Grep, Glob and LS, the light agent's own file and shell tools, run on
// the client in the session's folder through api.toolset. The plugin's section says when it serves
// ({ "plugins": { "toolset": { "serve": "auto" } } }): "auto" (the default) serves while the session's
// agent runs on a device, "on" and "off" force it. Its tools are kept from Claude Code, which has its
// own.
//
// Read, Grep, Glob, LS and BashOutput run at once. Write, Edit, Bash and BashStop follow the
// session's permission rules when they decide (allow or deny); otherwise the call opens a request in
// the panel with Allow once, Allow for this session and Deny. An "allow for the session" is kept per
// tool and, for Bash, per command's first word. A path outside the session's folders is refused
// unless an allow rule names it, whatever the tool would do. An edit's answer carries its path, its
// texts before and after and its patch as a JSON block after the text (the MCP result carries text;
// structured content is not offered), for the agent plugins to draw.

import type { Rules } from "./permissions.ts";
import { decide, inside, normalize, pathOf } from "./permissions.ts";

const NAMES = ["Read", "Write", "Edit", "Bash", "BashOutput", "BashStop", "Grep", "Glob", "LS"];
const APPROVED = ["Write", "Edit", "Bash", "BashStop"];

const CATEGORY: Record<string, string> = {
  Read: "read",
  Write: "edit",
  Edit: "edit",
  Bash: "run",
  BashOutput: "read",
  BashStop: "run",
  Grep: "search",
  Glob: "search",
  LS: "read",
};

const ALLOW_ONCE = "Allow once";
const ALLOW_SESSION = "Allow for this session";
const DENY = "Deny";

const { obj, str } = harness.util;

harness.plugin({
  id: "toolset",
  defaults: () => ({ serve: "auto" }),
  activate(api) {
    const section = obj(api.settings.section());
    const serve = section !== null && str(section["serve"]).length > 0 ? str(section["serve"]) : "auto";
    if (serve === "off") return;

    /** The calls let through for the rest of the session: a tool's name, or "Bash <first word>". */
    let allowed: string[] = [];

    /** `path` with every symlink among its existing folders resolved (a new file keeps its name under them). */
    const canonical = (path: string): string => {
      const real = api.fs.realpath(path);
      if (real.length > 0 && real !== path) return real;
      if (path === "/" || path.length === 0) return path;
      const at = path.lastIndexOf("/");
      const parent = at > 0 ? path.slice(0, at) : "/";
      const name = path.slice(at + 1);
      const base = canonical(parent);
      return base === "/" ? "/" + name : base + "/" + name;
    };
    const folders = (): string[] => {
      const out: string[] = [];
      for (const f of api.folders.list()) out.push(canonical(normalize(f)));
      return out;
    };
    const cwdOf = (list: string[]): string => (list.length > 0 ? list[0] : canonical(normalize(api.fs.home())));
    const home = (): string => canonical(normalize(api.fs.home()));
    const rulesNow = (): Rules => {
      const perms = api.harness.info().config.effective.permissions;
      return { allow: perms.allow.slice(), ask: perms.ask.slice(), deny: perms.deny.slice() };
    };

    /** What a permission request asks about: the file, the command, the background job. */
    const subjectOf = (name: string, input: Record<string, unknown>): string => {
      if (name === "Bash") return "Bash: " + str(input["command"]);
      if (name === "BashStop") return "BashStop " + str(input["id"]);
      const path = str(input["file_path"]).length > 0 ? str(input["file_path"]) : str(input["path"]);
      return path.length > 0 ? name + " " + path : name;
    };

    /** The key an "allow for the session" is kept under. */
    const keyOf = (name: string, input: Record<string, unknown>): string => {
      if (name !== "Bash") return name;
      const command = str(input["command"]).trim();
      const word = command.split(/\s+/)[0] ?? "";
      return "Bash " + word;
    };

    /** The user's answer to a permission request: "once", "session" or "deny". */
    const ask = async (name: string, input: Record<string, unknown>): Promise<"once" | "session" | "deny"> => {
      const reply = await api.conversation.ask({
        category: "question",
        name,
        permission: true,
        questions: [
          {
            question: subjectOf(name, input),
            header: "Permission",
            options: [
              { label: ALLOW_ONCE, description: "this call runs" },
              { label: ALLOW_SESSION, description: "and the same call again without asking" },
              { label: DENY, description: "the agent is told you refused" },
            ],
          },
        ],
      });
      if (reply.state !== "answered" || reply.answers.length === 0 || reply.answers[0].labels.length === 0) return "deny";
      const label = reply.answers[0].labels[0];
      if (label === ALLOW_ONCE) return "once";
      if (label === ALLOW_SESSION) return "session";
      return "deny";
    };

    /** What a result answers: its text, and an edit's diff as a JSON block after it. */
    const answered = (r: harness.ToolsetResult): string => {
      const path = r.path ?? "";
      const patch = r.patch ?? "";
      if (path.length === 0 && patch.length === 0 && (r.oldText ?? "").length === 0 && (r.newText ?? "").length === 0) return r.text;
      const diff = JSON.stringify({ path: path, oldText: r.oldText ?? "", newText: r.newText ?? "", patch: patch });
      return r.text + "\n\n```json\n" + diff + "\n```";
    };

    const run = async (name: string, input: Record<string, unknown>): Promise<string> => {
      const foldersNow = folders();
      const cwd = cwdOf(foldersNow);
      const h = home();
      const rules = rulesNow();
      const decision = decide(rules, name, input, cwd, h);

      // A path outside the session's folders runs only when an allow rule names it.
      const path = pathOf(name, input, cwd, h);
      const real = path.length > 0 ? canonical(path) : "";
      if (real.length > 0) {
        let inFolders = false;
        for (const f of foldersNow) if (inside(real, f)) inFolders = true;
        if (!inFolders && decision !== "allow") {
          throw new Error("refused: " + real + " is outside the session's folders, and the permission rules do not allow it");
        }
      }
      if (decision === "deny") throw new Error("refused: the session's permission rules deny " + subjectOf(name, input));

      if (APPROVED.includes(name)) {
        const key = keyOf(name, input);
        if (decision !== "allow" && !allowed.includes(key)) {
          const reply = await ask(name, input);
          if (reply === "deny") throw new Error("the user denied " + name + ": " + subjectOf(name, input));
          if (reply === "session" && !allowed.includes(key)) allowed.push(key);
        }
      }

      const result = await api.toolset.run(name, input);
      if (result.isError) throw new Error(result.text);
      return answered(result);
    };

    const tools = api.toolset.list().filter((tool) => NAMES.includes(tool.name));

    /** Whether the tools are on the server now. */
    let serving = false;

    /** Serve when `serve` says so: "on" always, "auto" while the chosen agent runs on a device. */
    const sync = (): void => {
      const device = serve === "on" ? "forced" : serve === "auto" ? api.state.info().lightcode.device : "";
      const want = device.length > 0;
      if (want === serving) return;
      serving = want;
      if (want) {
        for (const tool of tools) {
          api.tools.add({
            name: tool.name,
            category: CATEGORY[tool.name] ?? "",
            description: tool.description,
            input: tool.input,
            except: ["claude"],
            call: (args: Record<string, unknown>) => run(tool.name, args),
          });
        }
      } else {
        for (const tool of tools) api.tools.remove(tool.name);
      }
    };
    sync();
    // The ACP plugin sets the device in an info event when a device session starts and clears it when
    // the agent stops, so this hears both and the tools follow.
    api.on("conversationChanged", sync);
  },
});

export {};
