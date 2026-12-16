// The description of a ready worker, as one shell script over the device's SSH and the parser of
// what it prints (REMOTE.md, "Preparing a worker"). Everything the script reads is a value a step
// can put in place: the OS and architecture, lightcode and its built-in plugins, the node, git,
// ripgrep, the agents and their logins, and the light agent providers with keys.
import { listOf, recordOf, str } from "@lightstart/lib/json.ts";
import { identity } from "../../identity.ts";

/** What the check found on the worker. */
export class WorkerCheck {
  os = "";
  arch = "";
  home = "";
  lightcodePath = "";
  /** The version part of `lightcode <version> built <time>`. */
  lightcodeVersion = "";
  /** The build stamp in the installed built-in plugins (`.lightcode-build`), "" when absent. */
  pluginsVersion = "";
  nodeKind = "";
  nodeActive = false;
  nodeAnswers = false;
  git = "";
  rg = "";
  sudo = false;
  claudePath = "";
  claudeVersion = "";
  claudeAuth = false;
  opencodePath = "";
  opencodeVersion = "";
  opencodeAuth = false;
  lightAgentProviders: string[] = [];
}

/** The marker the check script carries, so a runner can tell it from every other command. */
export const CHECK_MARK = "lightcode --prepare check";

const lines = (script: string[]): string => script.join("\n") + "\n";

/** The one script the check runs over the device's SSH. */
export const CHECK_SCRIPT = lines([
  "set +e",
  "say() { printf '%s=%s\\n' \"$1\" \"$2\"; }",
  "# " + CHECK_MARK,
  "say os \"$(uname -s 2>/dev/null)\"",
  "say arch \"$(uname -m 2>/dev/null)\"",
  "say home \"$HOME\"",
  "lc=\"\"",
  "if [ -x \"$HOME/.local/bin/" + identity.name + "\" ]; then lc=\"$HOME/.local/bin/" + identity.name + "\"; else lc=$(command -v " + identity.name + " 2>/dev/null); fi",
  "say lightcode_path \"$lc\"",
  "if [ -n \"$lc\" ]; then say lightcode_version \"$(\"$lc\" --version 2>/dev/null | head -n 1)\"; fi",
  "pv=\"\"",
  "for f in \"$HOME/" + identity.storeFolder + "/plugins\"/*/.lightcode-build; do if [ -f \"$f\" ]; then pv=$(head -n 1 \"$f\"); break; fi; done",
  "say plugins_version \"$pv\"",
  "osn=$(uname -s 2>/dev/null)",
  "if [ \"$osn\" = \"Darwin\" ]; then",
  "  say node_kind launchd",
  "  if launchctl list dev." + identity.name + ".node >/dev/null 2>&1; then say node_active yes; else say node_active no; fi",
  "else",
  "  say node_kind systemd",
  "  if systemctl --user is-active " + identity.name + "-node.service >/dev/null 2>&1; then say node_active yes; else say node_active no; fi",
  "fi",
  "na=no",
  "hs=\"$HOME/" + identity.storeFolder + "/hub/hub.json\"",
  "if [ -f \"$hs\" ] && command -v curl >/dev/null 2>&1; then",
  "  hp=$(sed -n 's/.*\"port\"[ ]*:[ ]*\\([0-9][0-9]*\\).*/\\1/p' \"$hs\" | head -n 1)",
  "  ht=$(sed -n 's/.*\"token\"[ ]*:[ ]*\"\\([^\"]*\\)\".*/\\1/p' \"$hs\" | head -n 1)",
  "  if [ -n \"$hp\" ] && [ -n \"$ht\" ]; then if curl -fsS -m 3 -H \"Authorization: Bearer $ht\" \"http://127.0.0.1:$hp/api/state\" >/dev/null 2>&1; then na=yes; fi; fi",
  "fi",
  "say node_answers \"$na\"",
  "say git \"$(command -v git 2>/dev/null)\"",
  "say rg \"$(command -v rg 2>/dev/null)\"",
  "if sudo -n true >/dev/null 2>&1; then say sudo yes; else say sudo no; fi",
  "cl=$(command -v claude 2>/dev/null)",
  "if [ -z \"$cl\" ] && [ -x \"$HOME/.local/bin/claude\" ]; then cl=\"$HOME/.local/bin/claude\"; fi",
  "say claude_path \"$cl\"",
  "if [ -n \"$cl\" ]; then",
  "  say claude_version \"$(\"$cl\" --version 2>/dev/null | head -n 1)\"",
  "  if \"$cl\" auth status >/dev/null 2>&1; then say claude_auth yes; else say claude_auth no; fi",
  "fi",
  "op=$(command -v opencode 2>/dev/null)",
  "if [ -z \"$op\" ] && [ -x \"$HOME/.opencode/bin/opencode\" ]; then op=\"$HOME/.opencode/bin/opencode\"; fi",
  "say opencode_path \"$op\"",
  "if [ -n \"$op\" ]; then say opencode_version \"$(\"$op\" --version 2>/dev/null | head -n 1)\"; fi",
  "if [ -s \"$HOME/.local/share/opencode/auth.json\" ]; then say opencode_auth yes; else say opencode_auth no; fi",
  "if [ -n \"$lc\" ]; then",
  "  \"$lc\" --light-agent-models 2>/dev/null | while IFS= read -r line; do",
  "    case \"$line\" in *\": key set\") say light_agent_provider \"$line\";; esac",
  "  done",
  "fi",
]);

const boolOf = (value: string): boolean => value === "yes" || value === "true" || value === "1";

/** The version part of a `lightcode <version> built <time>` line. */
export const versionOf = (line: string): string => {
  const m = /^lightcode\s+(\S+)/.exec(line.trim());
  return m !== null ? m[1] : line.trim();
};

/** The provider id in a `--light-agent-models` line that says its key is set. */
export const providerOf = (line: string): string => {
  const m = /\(([^)]+)\):\s*key set\s*$/.exec(line.trim());
  return m !== null ? m[1] : "";
};

/** What the check script printed, as a `WorkerCheck`. */
export const parseCheck = (text: string): WorkerCheck => {
  const c = new WorkerCheck();
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    if (line.length === 0) continue;
    const at = line.indexOf("=");
    if (at <= 0) continue;
    const key = line.slice(0, at);
    const value = line.slice(at + 1);
    if (key === "os") c.os = value;
    else if (key === "arch") c.arch = value;
    else if (key === "home") c.home = value;
    else if (key === "lightcode_path") c.lightcodePath = value;
    else if (key === "lightcode_version") c.lightcodeVersion = versionOf(value);
    else if (key === "plugins_version") c.pluginsVersion = value;
    else if (key === "node_kind") c.nodeKind = value;
    else if (key === "node_active") c.nodeActive = boolOf(value);
    else if (key === "node_answers") c.nodeAnswers = boolOf(value);
    else if (key === "git") c.git = value;
    else if (key === "rg") c.rg = value;
    else if (key === "sudo") c.sudo = boolOf(value);
    else if (key === "claude_path") c.claudePath = value;
    else if (key === "claude_version") c.claudeVersion = value;
    else if (key === "claude_auth") c.claudeAuth = boolOf(value);
    else if (key === "opencode_path") c.opencodePath = value;
    else if (key === "opencode_version") c.opencodeVersion = value;
    else if (key === "opencode_auth") c.opencodeAuth = boolOf(value);
    else if (key === "light_agent_provider" || key === "harness_provider") {
      const p = providerOf(value);
      if (p.length > 0 && !c.lightAgentProviders.includes(p)) c.lightAgentProviders.push(p);
    }
  }
  return c;
};

/** A check's lines as JSON, for tests and for the mode. */
export const checkJson = (c: WorkerCheck): unknown => {
  const providers: unknown[] = [];
  for (const p of c.lightAgentProviders) providers.push(p);
  return {
    os: c.os,
    arch: c.arch,
    home: c.home,
    lightcodePath: c.lightcodePath,
    lightcodeVersion: c.lightcodeVersion,
    pluginsVersion: c.pluginsVersion,
    nodeKind: c.nodeKind,
    nodeActive: c.nodeActive,
    nodeAnswers: c.nodeAnswers,
    git: c.git,
    rg: c.rg,
    sudo: c.sudo,
    claudePath: c.claudePath,
    claudeVersion: c.claudeVersion,
    claudeAuth: c.claudeAuth,
    opencodePath: c.opencodePath,
    opencodeVersion: c.opencodeVersion,
    opencodeAuth: c.opencodeAuth,
    lightAgentProviders: providers,
  };
};

/** Read the JSON `checkJson` wrote, for a caller that keeps only text between steps. */
export const checkFromJson = (value: unknown): WorkerCheck => {
  const c = new WorkerCheck();
  const r = recordOf(value);
  if (r === null) return c;
  c.os = str(r["os"]);
  c.arch = str(r["arch"]);
  c.home = str(r["home"]);
  c.lightcodePath = str(r["lightcodePath"]);
  c.lightcodeVersion = str(r["lightcodeVersion"]);
  c.pluginsVersion = str(r["pluginsVersion"]);
  c.nodeKind = str(r["nodeKind"]);
  c.nodeActive = r["nodeActive"] === true;
  c.nodeAnswers = r["nodeAnswers"] === true;
  c.git = str(r["git"]);
  c.rg = str(r["rg"]);
  c.sudo = r["sudo"] === true;
  c.claudePath = str(r["claudePath"]);
  c.claudeVersion = str(r["claudeVersion"]);
  c.claudeAuth = r["claudeAuth"] === true;
  c.opencodePath = str(r["opencodePath"]);
  c.opencodeVersion = str(r["opencodeVersion"]);
  c.opencodeAuth = r["opencodeAuth"] === true;
  for (const v of listOf(r["lightAgentProviders"])) {
    const p = str(v);
    if (p.length > 0) c.lightAgentProviders.push(p);
  }
  return c;
};
