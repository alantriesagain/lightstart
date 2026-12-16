// The plugin API's `scope` calls (runtime.ts dispatches by namespace): whether the session's
// agent is locked to its folders, and how. The setting is the user's own config.json alone.
import { PreludePart } from "@lightstart/plugins/prelude.ts";
import type { JsRuntime } from "../runtime/runtime.ts";
import { HostAnswer } from "@lightstart/plugins/engine.ts";
import { Scope, scopeSettingOf } from "../services/scope.ts";
import { answer } from "./values.ts";

/** Plugin call `name` with its arguments `a`, answered; null for a call of another namespace. */
export const answerScope = (rt: JsRuntime, name: string, _a: unknown[]): HostAnswer | null => {
  switch (name) {
    case "scope.state": {
      const scope = new Scope(scopeSettingOf(rt.host.session.store));
      return answer(scope.state());
    }
  }
  return null;
};

/** The `scope` namespace of the plugin API, its JS side. */
export const NAMESPACE_SCOPE = new PreludePart("scope", `        state: () => call("scope.state"),
`);
