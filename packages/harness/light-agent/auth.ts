// The keys the light agent speaks to providers and search APIs with (Brave, Tavily, Exa): the
// environment variable first, then `~/.lightcode/auth.json` (`{"<provider>": {"key": "..."}}`,
// readable by the user alone), which `lightcode --light-agent-auth <provider>` writes from a line on
// stdin. No OAuth: a subscription's login is not a key the API takes.
import { chmodSync } from "node:fs";
import { dirname, join } from "node:path";
import { readTextOr, writeAtomic } from "@lightstart/lib/fs.ts";
import { isRecord, objectText, parseJson, recordOf, str } from "@lightstart/lib/json.ts";
import { Provider } from "./model/registry.ts";

/** Whether config.json beside `authPath` turns on the orchestrator profile (read whole each time). */
const orchestratorAt = (authPath: string): boolean => {
  const value = parseJson(readTextOr(join(dirname(authPath), "config.json"), ""));
  return isRecord(value) && (value as { profile?: unknown }).profile === "orchestrator";
};

export class Auth {
  readonly path: string;

  constructor(path: string) {
    this.path = path;
  }

  /** The key for `p`: its environment variable, else the file's entry; "" for none, and always "" under the orchestrator profile (keys stay off this machine). */
  keyFor(p: Provider): string {
    if (orchestratorAt(this.path)) return "";
    if (p.keyEnv.length > 0) {
      const env = process.env[p.keyEnv] ?? "";
      if (env.length > 0) return env;
    }
    const root = recordOf(parseJson(readTextOr(this.path, "{}")));
    const entry = root !== null ? recordOf(root[p.id]) : null;
    return entry !== null ? str(entry["key"]) : "";
  }

  /** Whether `p` can be used: a provider with `"auth": "none"` needs no key, another needs one here. */
  usable(p: Provider): boolean {
    return p.auth === "none" || this.keyFor(p).length > 0;
  }

  /** "" when `--light-agent-auth` may keep a key here, else why the orchestrator profile refuses it. */
  keyRefusal(): string {
    return orchestratorAt(this.path) ? "the orchestrator profile keeps no keys on this machine: a provider with \"auth\": \"none\" goes through a relay" : "";
  }

  /** Keep `key` for provider `id` in the file, readable by the user alone. */
  writeKey(id: string, key: string): void {
    const root = recordOf(parseJson(readTextOr(this.path, "{}"))) ?? {};
    const ids: string[] = [];
    for (const k of Object.keys(root)) if (k !== id) ids.push(k);
    const keys: string[] = [];
    const values: string[] = [];
    for (const k of ids) {
      keys.push(k);
      values.push(JSON.stringify(root[k]));
    }
    keys.push(id);
    values.push(objectText(["key"], [JSON.stringify(key)]));
    writeAtomic(this.path, objectText(keys, values) + "\n");
    chmodSync(this.path, 0o600);
  }
}
