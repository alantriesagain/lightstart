// The plugin API's `folders` calls, answered for the runtime (runtime.ts dispatches by namespace):
// the folders the session may write in (ASSISTANT.md, Folders and access), the one it started in
// first, and the ones it adds. Adding resolves the path's links, keeps an existing folder that is
// not already there, records a folder.add event and asks the agent to restart at its turn's end on
// the same session, so it starts with the new folder.
import { statSync } from "node:fs";
import { realPath } from "@lightstart/lib/fs.ts";
import { PreludePart } from "@lightstart/plugins/prelude.ts";
import type { JsRuntime } from "../runtime/runtime.ts";
import { HostAnswer } from "@lightstart/plugins/engine.ts";
import { answer, str } from "./values.ts";

/** Plugin call `name` with its arguments `a`, answered; null for a call of another namespace. */
export const answerFolders = (rt: JsRuntime, name: string, a: unknown[]): HostAnswer | null => {
  switch (name) {
    case "folders.list": {
      const c = rt.host.conversation;
      const out: string[] = [];
      for (const f of c.folders) out.push(f);
      return answer(out);
    }
    case "folders.add": {
      const path = str(a[0]);
      if (path.length === 0) return answer(false);
      const real = realPath(path);
      try {
        if (!statSync(real).isDirectory()) return answer(false);
      } catch {
        return answer(false);
      }
      return answer(rt.host.conversation.addFolder(real));
    }
  }
  return null;
};

/** The `folders` namespace of the plugin API, its JS side: the calls these answers take. */
export const NAMESPACE_FOLDERS = new PreludePart("folders", `        list: () => call("folders.list"),
        add: (path) => call("folders.add", String(path)),
`);
