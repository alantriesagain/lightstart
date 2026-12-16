// The plugin API's `chat` and `widgets` calls, answered for the runtime (runtime.ts dispatches by
// namespace): the chat column's role, and the core's chat and tools widgets a plugin mounts as
// columns and tabs.
import { PreludePart } from "@lightstart/plugins/prelude.ts";
import type { JsRuntime } from "../runtime/runtime.ts";
import { OK } from "@lightstart/plugins/engine.ts";
import { HostAnswer } from "@lightstart/plugins/engine.ts";
import { str, num, strs, json, answer, answerText, objectText, refuse, cells } from "./values.ts";
import { insertText } from "@lightstart/light/native/tui";

/** Plugin call `name` with its arguments `a`, answered; null for a call of another namespace. */
export const answerWidgets = (rt: JsRuntime, name: string, a: unknown[]): HostAnswer | null => {
  const h = rt.host;
  switch (name) {
    case "widgets.chat": {
      // The chat widget as plugin `owner`'s column, `width` cells wide at a terminal's columns; a line from its composer goes to `onLine`.
      const widget = rt.chat;
      if (widget === null) return refuse("widgets.chat: no chat widget in rt build");
      const owner = str(a[0]);
      const widthFn = num(a[3]);
      const lineFn = num(a[4]);
      const l = rt.life(owner);
      const live = (): boolean => rt.alive(l);
      widget.mount(owner, str(a[1]), num(a[2]), (cols: number): number => {
        const half = Math.max(20, Math.floor(cols / 2));
        if (widthFn < 0 || !live()) return half;
        const r = rt.invoke(owner, widthFn, "[" + String(cols) + "]");
        return cells(r.status === OK ? (JSON.parse(r.text) as unknown) : null, half);
      });
      widget.onLine =
        lineFn >= 0
          ? (text: string) => {
              if (live()) rt.invoke(owner, lineFn, "[" + json(text) + "]");
            }
          : null;
      return answer(null);
    }
    case "widgets.tools": {
      // The Tools tab as plugin `owner`'s, in the tools column.
      const widget = rt.tools;
      if (widget === null) return refuse("widgets.tools: no tools widget in rt build");
      widget.mount(str(a[0]), str(a[1]), num(a[2]));
      return answer(null);
    }
    case "chat.loadEarlier":
      if (rt.chat !== null) rt.chat.pane.loadEarlier();
      return answer(null);
    case "chat.toTop":
      if (rt.chat !== null) rt.chat.pane.view.toTop();
      return answer(null);
    case "chat.toEnd":
      if (rt.chat !== null) rt.chat.pane.view.toEnd();
      return answer(null);
    case "chat.submit":
      h.roles.chat.submit(str(a[0]));
      return answer(null);
    case "composer.get": {
      // The composer's lines and caret, and whether it is empty, the suggestion strip shows, the request panel is open.
      const chat = rt.chat;
      if (chat === null) return answerText('{"lines":[""],"row":0,"col":0,"empty":true,"strip":false,"panel":false}');
      const i = chat.pane.input;
      return answerText(objectText(["lines", "row", "col", "empty", "strip", "panel"], [json(i.lines), String(i.row), String(i.col), json(i.isEmpty()), json(chat.pane.strip.visible), json(chat.pane.panel.active)]));
    }
    case "composer.set":
      // Its lines and caret (clamped).
      if (rt.chat !== null) rt.chat.pane.composer.set(strs(a[0]), num(a[1]), num(a[2]));
      return answer(null);
    case "composer.insert":
      if (rt.chat !== null) insertText(rt.chat.pane.input, str(a[0]));
      return answer(null);
    case "composer.setLabel":
      // The composer's border title ("You"; a keymap's mode indicator).
      if (rt.chat !== null) rt.chat.pane.label.value = str(a[0]);
      return answer(null);
    case "chat.showChat":
      h.roles.chat.showChat();
      return answer(null);
    case "chat.showRequest":
      h.roles.chat.showRequest(str(a[0]));
      return answer(null);
  }
  return null;
};

/** The `composer` namespace of the plugin API, its JS side: the calls these answers take. */
export const NAMESPACE_COMPOSER = new PreludePart("composer", `        get: () => call("composer.get"),
        set: (lines, row, col) => call("composer.set", Array.from(lines ?? [""], String), Number(row ?? 0), Number(col ?? 0)),
        insert: (text) => call("composer.insert", String(text)),
        setLabel: (text) => call("composer.setLabel", String(text)),
`);

/** The `chat` namespace of the plugin API, its JS side: the calls these answers take. */
export const NAMESPACE_CHAT = new PreludePart("chat", `        submit: (text) => call("chat.submit", String(text)),
        showChat: () => call("chat.showChat"),
        showRequest: (id) => call("chat.showRequest", String(id)),
        loadEarlier: () => call("chat.loadEarlier"),
        toTop: () => call("chat.toTop"),
        toEnd: () => call("chat.toEnd"),
`);

/** The `widgets` namespace of the plugin API, its JS side: the calls these answers take. */
export const NAMESPACE_WIDGETS = new PreludePart("widgets", `        chat: (w) => call("widgets.chat", id, String(w.title ?? "Chat"), Number(w.order ?? 0), typeof w.width === "function" ? fn((cols) => w.width(cols)) : -1, typeof w.onLine === "function" ? fn((text) => { w.onLine(text); }) : -1),
        code: (w) => call("widgets.code", id, String(w.title ?? "Code"), Number(w.order ?? 2), typeof w.onWrap === "function" ? fn((on) => { w.onWrap(on); }) : -1),
        tools: (w) => call("widgets.tools", id, String(w.title ?? "Tools"), Number(w.order ?? 0)),
`);
