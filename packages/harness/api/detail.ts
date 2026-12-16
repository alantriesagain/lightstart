// The plugin API's `detail` calls, answered for the runtime: what any harness's plugins show in the
// detail column, whoever plays its role (the code column in lightcode): a subagent's or a call's
// steps, a page of markdown, the tab shown, the view back at its top. An app without the role
// answers them as no-ops (NoCodeRole).
import { PreludePart } from "@lightstart/plugins/prelude.ts";
import { HostAnswer } from "@lightstart/plugins/engine.ts";
import type { JsRuntime } from "../runtime/runtime.ts";
import { MarkdownRows } from "../runtime/views.ts";
import { answer, answerText, json, objectText, str } from "./values.ts";

/** Plugin call `name` with its arguments `a`, answered; null for a call of another namespace. */
export const answerDetail = (rt: JsRuntime, name: string, a: unknown[]): HostAnswer | null => {
  const role = rt.host.roles.code;
  switch (name) {
    case "detail.openAgent":
      role.openAgent(str(a[0]));
      return answer(null);
    case "detail.openCall":
      role.openCall(str(a[0]));
      return answer(null);
    case "detail.markdown":
      role.openView(new MarkdownRows(str(a[1])), str(a[0]), null);
      return answer(null);
    case "detail.activeTab": {
      const tab = role.activeTab();
      return answerText(objectText(["id", "kind", "title"], [json(tab.id), json(tab.kind), json(tab.title)]));
    }
    case "detail.toTop":
      role.toTop();
      return answer(null);
  }
  return null;
};

/** The `detail` namespace of the plugin API, its JS side. */
export const NAMESPACE_DETAIL = new PreludePart("detail", `        openAgent: (id) => call("detail.openAgent", String(id)),
        openCall: (id) => call("detail.openCall", String(id)),
        markdown: (title, text) => call("detail.markdown", String(title), String(text)),
        activeTab: () => call("detail.activeTab"),
        toTop: () => call("detail.toTop"),
`);
