// The plugin API's `ui`, `keys`, `commands` and `clipboard` calls, answered for the runtime
// (runtime.ts dispatches by namespace): the tabs, strips and segments plugins draw, their keys and
// commands, the clipboard.
import { PreludePart } from "@lightstart/plugins/prelude.ts";
import type { JsRuntime } from "../runtime/runtime.ts";
import { BandPart, MenuEntry, SegmentContext, SegmentDef, TabColumnDecl } from "../screen/contributions.ts";
import { Command, Suggestion } from "@lightstart/kernel/commands.ts";
import { Action } from "@lightstart/kernel/actions.ts";
import { KeymapDef } from "../host/keymaps.ts";
import { KeyEntry, Layer, keySpec } from "@lightstart/kernel/keys.ts";
import { KeyEvent } from "@lightstart/light/native/tui";
import { Run } from "@lightstart/light/native/tui/lines.ts";
import { OK } from "@lightstart/plugins/engine.ts";
import { JsBand, JsPanel, PANEL_FNS, runsOf } from "../runtime/views.ts";
import { HostAnswer } from "@lightstart/plugins/engine.ts";
import { Ask } from "../conversation/requests.ts";
import { Chooser } from "../screen/chooser.ts";
import { SelectItem } from "@lightstart/tui/select.ts";
import { str, num, strs, list, json, answer, answerText, objectText, refuse, listText } from "./values.ts";
import { agendaText, lanesText, tableText } from "./rows.ts";

/** A suggestion as a plugin answers one: a string, or { value, label, detail }; every field `unknown`. */
interface Suggested {
  value?: unknown;
  label?: unknown;
  detail?: unknown;
}

/** `text` with C0 controls, DEL and C1 controls as spaces, cut to 200 characters. */
const clean = (text: string): string => {
  const stripped = text.replace(/[\u0000-\u001f\u007f-\u009f]/g, " ");
  return Array.from(stripped).slice(0, 200).join("");
};

/** The bytes a terminal notification writes for `title`, `body` under `protocol` ("" for none). */
const notification = (title: string, body: string, protocol: string): string => {
  const t = clean(title);
  const b = clean(body);
  if (protocol === "osc777") return "\x1b]777;notify;" + t.replace(/;/g, ",") + ";" + b.replace(/;/g, ",") + "\x07";
  if (protocol === "osc9") return "\x1b]9;" + t + ": " + b + "\x07";
  if (protocol === "osc99") return "\x1b]99;i=1:d=0;" + t + "\x1b\\" + "\x1b]99;i=1:d=1:p=body;" + b + "\x1b\\";
  return "";
};

/** A choose's answer: the picked value ("", or the text typed instead) and the key that closed it ("" when dismissed). */
const chosenText = (value: string, key: string): string => objectText(["value", "key"], [json(value), json(key)]);

/** The value a choose's reply picks: its first answer's label, its typed text, or "" when it was not answered. */
const chosenValue = (text: string, labels: string[], values: string[]): string => {
  let parsed: unknown = null;
  try {
    parsed = JSON.parse(text);
  } catch {
    return chosenText("", "");
  }
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) return chosenText("", "");
  const reply = parsed as { state?: unknown; answers?: unknown };
  if (str(reply.state) !== "answered") return chosenText("", "");
  let picked = "";
  for (const a of list(reply.answers)) {
    if (a === null || typeof a !== "object" || Array.isArray(a)) continue;
    const answer = a as { labels?: unknown; text?: unknown };
    const chosen = strs(answer.labels);
    if (chosen.length > 0) {
      const at = labels.indexOf(chosen[0]);
      if (at >= 0) picked = values[at];
    }
    const typed = str(answer.text);
    if (picked.length === 0 && typed.length > 0) picked = typed;
  }
  return chosenText(picked, "enter");
};

/** A completer's answer (JSON text of an array) as suggestions; strings are their own label. */
/** What runs plugin `owner`'s function `fn` for a key (its fields as JSON) and a count; true when the function answered true. */
const runner = (rt: JsRuntime, owner: string, fn: number): ((key: KeyEvent, count: number) => boolean) => (key: KeyEvent, count: number): boolean => {
  const v: unknown = { spec: keySpec(key.key, key.text, key.ctrl, key.alt, key.shift), name: key.key, text: key.text, ctrl: key.ctrl, alt: key.alt, shift: key.shift };
  const r = rt.invoke(owner, fn, json([v, count]));
  return r.status === OK && r.text === "true";
};

const suggestionsOf = (text: string): Suggestion[] => {
  const out: Suggestion[] = [];
  let v: unknown = null;
  try {
    v = JSON.parse(text);
  } catch {
    return out;
  }
  if (!Array.isArray(v)) return out;
  for (const x of v as unknown[]) {
    if (typeof x === "string") out.push(new Suggestion(x, x, ""));
    else if (x !== null && typeof x === "object" && !Array.isArray(x)) {
      const s = x as Suggested;
      const value = str(s.value);
      if (value.length > 0) out.push(new Suggestion(value, str(s.label).length > 0 ? str(s.label) : value, str(s.detail)));
    }
  }
  return out;
};

/** Plugin call `name` with its arguments `a`, answered; null for a call of another namespace. */
export const answerUi = (rt: JsRuntime, name: string, a: unknown[]): HostAnswer | null => {
  const h = rt.host;
  const k = h.kernel;
  switch (name) {
    case "commands.add": {
      const owner = str(a[0]);
      const fn = num(a[4]);
      const c = new Command(str(a[1]), str(a[2]), str(a[3]), owner, (arg: string) => {
        rt.invoke(owner, fn, json([arg]));
      });
      const complete = num(a[5]);
      if (complete >= 0)
        c.onComplete = (arg: string): Suggestion[] => {
          const r = rt.invoke(owner, complete, json([arg]));
          return r.status === OK ? suggestionsOf(r.text) : [];
        };
      k.commands.add(c);
      return answer(null);
    }
    case "commands.run":
      return answer(k.commands.run(str(a[0])));
    case "commands.remove":
      // Plugin `owner` drops its command `name`.
      return answer(k.commands.remove(str(a[1]), str(a[0])));
    case "keys.add": {
      // A key bound to a function of plugin `owner`: an action named after the key (`<owner>:<spec>`); a spec of "" is a hint alone (named after its text).
      const owner = str(a[0]);
      const spec = str(a[1]);
      const hint = str(a[3]);
      k.actions.add(new Action(owner + ":" + (spec.length > 0 ? spec : "hint:" + hint), str(a[2]), hint, spec.length > 0 ? [spec] : [], owner, runner(rt, owner, num(a[4]))));
      return answer(null);
    }
    case "keys.action": {
      // Action `id` of plugin `owner` in `scope`, with its help and default keys; its function gets the key and a count.
      const owner = str(a[0]);
      const id = str(a[1]);
      if (id.length === 0) return refuse("an action needs an id");
      k.actions.add(new Action(id, str(a[2]), str(a[3]), strs(a[4]), owner, runner(rt, owner, num(a[5]))));
      return answer(null);
    }
    case "keys.layer": {
      // A keymap of plugin `owner`: rows of [scope, spec, actions | null] (the prelude flattens the table).
      const owner = str(a[0]);
      const id = str(a[1]);
      if (id.length === 0) return refuse("a layer needs an id");
      const entries: KeyEntry[] = [];
      for (const v of list(a[2])) {
        const row = list(v);
        if (row.length < 3 || str(row[1]).length === 0) continue;
        entries.push(new KeyEntry(str(row[0]), str(row[1]), strs(row[2]), row[2] === null));
      }
      k.keys.addLayer(new Layer(id, owner, entries));
      return answer(null);
    }
    case "keys.keymap":
      // A keymap plugin `owner` brings, for /keymap's list; it turns its layers on when state.keymap names it.
      h.keys.add(new KeymapDef(str(a[1]), str(a[2]), str(a[0])));
      return answer(null);
    case "keys.run": {
      // Action `id` run `count` times over, as by a key named "none"; false when there is none or it did not take it.
      const act = k.actions.find(str(a[0]));
      return answer(act !== null && act.onRun(new KeyEvent("none", "", false, false, false), Math.max(1, num(a[1]))));
    }
    case "keys.on":
      return answer(k.keys.setLayer(str(a[0]), str(a[1]), true));
    case "keys.off":
      return answer(k.keys.setLayer(str(a[0]), str(a[1]), false));
    case "ui.panel": {
      const owner = str(a[0]);
      const fns: number[] = [];
      if (Array.isArray(a[4])) for (const f of a[4] as unknown[]) fns.push(num(f));
      while (fns.length < PANEL_FNS) fns.push(-1);
      const p = new JsPanel(rt, owner, str(a[1]), str(a[2]), num(a[3]), fns, a[6] === true);
      // Any declared tab column ("side", the files column, by default); one no harness or plugin declared shows nowhere.
      p.column = str(a[5]).length > 0 ? str(a[5]) : "side";
      rt.views.addPanel(p);
      h.screen.addPanel(owner, p);
      // A tree panel takes the keys its plugin did not bind: the plugin's actions in the scope are tried first.
      if (p.tree !== null) k.actions.add(new Action(owner + ":panel:" + p.id, p.id, "", ["*"], owner, (key: KeyEvent) => p.key(key)));
      return answer(null);
    }
    case "ui.table":
      return answerText(tableText(a[0], a[1], num(a[2]), str(a[3])));
    case "ui.agenda":
      return answerText(agendaText(a[0], num(a[1]), num(a[2]), str(a[3])));
    case "ui.lanes":
      return answerText(lanesText(a[0], num(a[1]), str(a[2])));
    case "ui.column": {
      // A tab column of the plugin's own, beside the harness's; its tabs are panels naming it.
      h.screen.declareTabColumn(str(a[0]), new TabColumnDecl(str(a[1]), str(a[2]), num(a[3])));
      return answer(null);
    }
    case "ui.band": {
      const owner = str(a[0]);
      const b = new JsBand(rt, str(a[1]), owner, num(a[5]), num(a[6]));
      rt.views.addBand(b as unknown);
      h.screen.addBand(owner, new BandPart(str(a[1]), str(a[2]), str(a[3]), num(a[4]), b));
      return answer(null);
    }
    case "ui.menu": {
      // A row of the menu bar: entry `label` ("-" for a separator) of menu `menu`, running action `action`.
      const owner = str(a[0]);
      h.screen.addMenuEntry(owner, new MenuEntry(str(a[1]), str(a[2]), str(a[3]), num(a[4])));
      return answer(null);
    }
    case "ui.menus": {
      // Replace plugin `owner`'s rows under menu `menu`: rows of { label, action, order }; "-" is a separator.
      const owner = str(a[0]);
      const menu = str(a[1]);
      const entries: MenuEntry[] = [];
      const rows = list(a[2]);
      for (let i = 0; i < rows.length; i++) {
        const v = rows[i];
        if (v === null || typeof v !== "object" || Array.isArray(v)) continue;
        const r = v as { label?: unknown; action?: unknown; order?: unknown };
        const label = str(r.label);
        if (label.length === 0) continue;
        entries.push(new MenuEntry(menu, label, str(r.action), typeof r.order === "number" ? r.order : i));
      }
      h.screen.setMenuEntries(owner, menu, entries);
      return answer(null);
    }
    case "ui.write": {
      // Raw text to the user's terminal, through the write the clipboard and notifications use.
      const write = rt.host.screen.clipboard.onWrite;
      if (write !== null) write(str(a[0]));
      return answer(null);
    }
    case "ui.refresh": {
      const id = str(a[1]);
      for (const p of rt.views.panels) if (p.id === id && p.owner === str(a[0])) p.refresh();
      for (const b of rt.views.bands) if (b.id === id && b.owner === str(a[0])) b.refresh();
      return answer(null);
    }
    case "ui.reveal":
      for (const p of rt.views.panels)
        if (p.id === str(a[1]) && p.owner === str(a[0])) p.reveal(typeof a[2] === "string" ? str(a[2]) : String(num(a[2])), strs(a[3]));
      return answer(null);
    case "ui.cursor":
      for (const p of rt.views.panels) if (p.id === str(a[1]) && p.owner === str(a[0])) return answer(p.cursor());
      return answer("");
    case "ui.expanded":
      for (const p of rt.views.panels) if (p.id === str(a[1]) && p.owner === str(a[0])) return answerText(listText(p.expanded().map((id: string) => json(id))));
      return answerText(listText([]));
    case "ui.setExpanded":
      for (const p of rt.views.panels) if (p.id === str(a[1]) && p.owner === str(a[0])) p.setExpanded(strs(a[2]));
      return answer(null);
    case "ui.setGuides":
      for (const p of rt.views.panels) if (p.id === str(a[1]) && p.owner === str(a[0])) p.setGuides(a[2] === true);
      return answer(null);
    case "ui.segment": {
      const owner = str(a[0]);
      const draw = num(a[2]);
      const press = num(a[3]);
      h.screen.segments.add(
        new SegmentDef(
          str(a[1]),
          owner,
          (ctx: SegmentContext): Run[] => {
            const r = rt.invoke(owner, draw, "[" + rt.segmentContext(ctx) + "]");
            if (r.status !== OK) return [];
            let v: unknown = null;
            try {
              v = JSON.parse(r.text);
            } catch {
              return [];
            }
            return runsOf(v);
          },
          press >= 0
            ? () => {
                rt.invoke(owner, press, "[]");
              }
            : null,
        ),
      );
      return answer(null);
    }
    case "ui.drawSegment": {
      // A compiled plugin's segment, drawn for a JS one (the status table) from the context it was given.
      const def = h.screen.segments.find(str(a[0]));
      if (def === null) return answer(null);
      const given = a[1] !== null && typeof a[1] === "object" && !Array.isArray(a[1]) ? (a[1] as { folderName?: unknown; message?: unknown; note?: unknown; busy?: unknown; spinner?: unknown; now?: unknown }) : null;
      const ctx = new SegmentContext();
      ctx.info = h.conversation.info;
      if (given !== null) {
        ctx.folderName = str(given.folderName);
        ctx.message = str(given.message);
        ctx.note = str(given.note);
        ctx.busy = given.busy === true;
        ctx.spinner = str(given.spinner);
        ctx.now = typeof given.now === "number" ? given.now : Date.now();
      }
      const parts: string[] = [];
      for (const r of def.draw(ctx)) parts.push(objectText(["text", "fg", "bg", "bold", "dim", "italic", "underline"], [json(r.text), json(r.fg), json(r.bg), json(r.bold), json(r.dim), json(r.italic), json(r.underline)]));
      return answerText("[" + parts.join(",") + "]");
    }
    case "ui.pressSegment": {
      const def = h.screen.segments.find(str(a[0]));
      const press = def !== null ? def.onSegmentPress : null;
      if (press === null) return answer(false);
      press();
      return answer(true);
    }
    case "ui.moveColumn": {
      // Move column `id` to `index` among the columns, the order state.json keeps for the next run.
      const moved = h.screen.moveColumn(str(a[1]), num(a[2]));
      if (moved) h.kernel.settings.setState("columnOrder", h.screen.columnOrder());
      return answer(moved);
    }
    case "ui.bell": {
      // The terminal's bell: the same write the clipboard uses, so a terminal beeps, flashes or hints.
      const write = rt.host.screen.clipboard.onWrite;
      if (write !== null) write("\x07");
      return answer(null);
    }
    case "ui.notify": {
      // A notification written through the terminal (an OSC sequence), so it reaches the user's own
      // terminal locally and over SSH; an unknown protocol writes nothing.
      const write = rt.host.screen.clipboard.onWrite;
      if (write !== null) {
        const bytes = notification(str(a[0]), str(a[1]), str(a[2]));
        if (bytes.length > 0) write(bytes);
      }
      return answer(null);
    }
    case "ui.focused": {
      const focus = rt.host.screen.terminalFocus;
      return answer(focus < 0 ? null : focus === 1);
    }
    case "ui.choosing":
      // Whether a dropdown pick is open over the screen (the status band draws its field's caret).
      return answer(h.screen.chooser !== null);
    case "ui.choose": {
      // A plugin's list for the user: a Select in the request panel, or a dropdown under the cell it
      // opened from, answering the item's value and the key that closed it ("" when dismissed).
      const owner = str(a[0]);
      const fn = num(a[6]);
      const title = str(a[1]);
      const labels: string[] = [];
      const values: string[] = [];
      const choices: unknown[] = [];
      const items: SelectItem[] = [];
      for (const v of list(a[2])) {
        if (v === null || typeof v !== "object" || Array.isArray(v)) continue;
        const r = v as { value?: unknown; label?: unknown; detail?: unknown };
        const value = str(r.value);
        const label = str(r.label).length > 0 ? str(r.label) : value;
        if (label.length === 0) continue;
        labels.push(label);
        values.push(value);
        items.push(new SelectItem(value, label, str(r.detail)));
        const choice: unknown = { label: label, description: str(r.detail) };
        choices.push(choice);
      }
      const filtering = a[3] === true;
      const at = str(a[4]);
      if (at === "dropdown") {
        const keys = strs(a[5]);
        const anchor = h.screen.chooseAnchor !== null ? h.screen.chooseAnchor() : { x: 2, y: 2 };
        if (h.screen.chooser !== null) h.screen.chooser.cancel();
        let settle: (text: string) => void = () => {};
        const reply = new Promise<string>((resolve) => {
          settle = resolve;
        });
        const chooser = new Chooser(items, filtering, keys, anchor.x, anchor.y, (c) => {
          h.screen.closeChooser();
          settle(chosenText(c.value, c.key));
        });
        rt.settle(owner, fn, reply);
        h.screen.showChooser(chooser);
        return answer(null);
      }
      const question: unknown = { question: title, header: "", options: choices };
      const request: unknown = { category: "question", name: "choose", questions: [question] };
      const ask = new Ask();
      const reply = new Promise<string>((resolve) => {
        ask.onReplied = (text: string) => resolve(chosenValue(text, labels, values));
      });
      rt.settle(owner, fn, reply);
      h.conversation.ask(ask, request);
      return answer(null);
    }
    case "ui.notice":
      // A notice in the chat, as /help answers: idle, after the last turn.
      h.conversation.model.notice(str(a[0]), "info", str(a[1]), "");
      h.conversation.changed();
      return answer(null);
    case "clipboard.copy":
      return answer(h.screen.copy(str(a[0])));
    case "clipboard.history":
      return answerText(listText(h.screen.clipboardHistory().map((t: string) => json(t))));
  }
  return null;
};

/** The `commands` namespace of the plugin API, its JS side: the calls these answers take. */
export const NAMESPACE_COMMANDS = new PreludePart("commands", `        add: (c) => call("commands.add", id, String(c.name), String(c.usage ?? ""), String(c.help ?? ""), fn((arg) => { c.run(arg); }), typeof c.complete === "function" ? fn((arg) => c.complete(arg) ?? []) : -1),
        run: (text) => call("commands.run", String(text)),
        remove: (name) => call("commands.remove", id, String(name)),
`);

/** The `keys` namespace of the plugin API, its JS side: the calls these answers take. */
export const NAMESPACE_KEYS = new PreludePart("keys", `        add: (spec, scope, hint, f) => call("keys.add", id, String(spec), String(scope ?? ""), String(hint ?? ""), fn((key, count) => (typeof f === "function" ? f(key, count) : false) === true)),
        // A keymap as rows of [scope, spec, actions | null]: the core reads a flat list.
        layer: (layerId, table) => {
          const rows = [];
          const t = table ?? {};
          for (const scope of Object.keys(t)) {
            const specs = t[scope] ?? {};
            for (const spec of Object.keys(specs)) {
              const v = specs[spec];
              rows.push([scope, spec, v === null ? null : Array.isArray(v) ? v.map(String) : [String(v)]]);
            }
          }
          call("keys.layer", id, String(layerId), rows);
          return Object.freeze({ on: () => call("keys.on", id, String(layerId)), off: () => call("keys.off", id, String(layerId)) });
        },
        run: (actionId, count) => call("keys.run", String(actionId), Number(count ?? 1)),
        keymap: (k) => call("keys.keymap", id, String(k.id), String(k.name ?? k.id)),
        action: (a) => call("keys.action", id, String(a.id), String(a.scope ?? ""), String(a.help ?? ""), Array.isArray(a.key) ? a.key.map(String) : a.key === undefined || a.key === null ? [] : [String(a.key)], fn((key, count) => a.run(key, count) === true)),
`);

/** The `ui` namespace of the plugin API, its JS side: the calls these answers take. */
export const NAMESPACE_UI = new PreludePart("ui", `        panel: (p) => {
          const pid = String(p.id);
          call("ui.panel", id, pid, String(p.title ?? pid), Number(p.order ?? 50), [
            fn(() => p.count()),
            fn((from, count, width) => p.rows(from, count, width)),
            opt(p.info, () => p.info()),
            opt(p.width, (cols) => p.width(cols)),
            opt(p.press, (row, x) => { p.press(row, x); }),
            opt(p.infoPress, (x) => { p.infoPress(x); }),
            opt(p.shown, () => { p.shown(); }),
            opt(p.badge, () => p.badge()),
            opt(p.hidden, () => { p.hidden(); }),
            opt(p.nodes, (parent) => p.nodes(parent)),
            opt(p.activate, (row) => { p.activate(row); }),
            opt(p.toggle, (row, open) => { p.toggle(row, open); }),
            opt(p.highlight, (row) => { p.highlight(row); }),
          ], String(p.column ?? "side"), p.guides === true);
          return Object.freeze({
            refresh: () => call("ui.refresh", id, pid),
            reveal: (row, path) => call("ui.reveal", id, pid, typeof row === "number" ? Number(row) : String(row), Array.from(path ?? [], String)),
            cursor: () => call("ui.cursor", id, pid),
            expanded: () => call("ui.expanded", id, pid),
            setExpanded: (ids) => call("ui.setExpanded", id, pid, Array.from(ids ?? [], String)),
            setGuides: (on) => call("ui.setGuides", id, pid, on === true),
          });
        },
        table: (columns, rows, width, selected) => call("ui.table", Array.from(columns ?? []), Array.from(rows ?? []), Number(width), String(selected ?? "")),
        agenda: (items, width, now, selected) => call("ui.agenda", Array.from(items ?? []), Number(width), Number(now ?? Date.now()), String(selected ?? "")),
        lanes: (lanes, width, selected) => call("ui.lanes", Array.from(lanes ?? []), Number(width), String(selected ?? "")),
        column: (c) => call("ui.column", id, String(c.id), String(c.title ?? c.id), Number(c.order ?? 1.5)),
        band: (b) => {
          const bid = String(b.id);
          call("ui.band", id, bid, String(b.under ?? ""), String(b.to ?? ""), Number(b.order ?? 50), fn((width) => b.lines(width)), typeof b.press === "function" ? fn((row, x) => { b.press(row, x); }) : -1);
          return Object.freeze({ refresh: () => call("ui.refresh", id, bid) });
        },
        segment: (s) => {
          call("ui.segment", id, String(s.name), fn((ctx) => s.draw(ctx)), typeof s.press === "function" ? fn(() => { s.press(); }) : -1);
        },
        menu: (m) => call("ui.menu", id, String(m.menu), String(m.label ?? ""), String(m.action ?? ""), Number(m.order ?? 50)),
        menus: (menu, rows) => call("ui.menus", id, String(menu), rows ?? []),
        write: (text) => call("ui.write", String(text)),
        notice: (text, detail) => call("ui.notice", String(text), String(detail ?? "")),
        choose: (options) => later("ui.choose", id, String(options?.title ?? ""), Array.isArray(options?.items) ? options.items : [], options?.filter === true, String(options?.at ?? "panel"), Array.isArray(options?.keys) ? options.keys.map(String) : []),
        moveColumn: (column, index) => call("ui.moveColumn", id, String(column), Number(index)),
        bell: () => call("ui.bell"),
        notify: (title, body, protocol) => call("ui.notify", String(title), String(body), String(protocol)),
        focused: () => call("ui.focused"),
        choosing: () => call("ui.choosing"),
        drawSegment: (name, ctx) => call("ui.drawSegment", String(name), ctx),
        pressSegment: (name) => call("ui.pressSegment", String(name)),
`);

/** The `clipboard` namespace of the plugin API, its JS side: the calls these answers take. */
export const NAMESPACE_CLIPBOARD = new PreludePart("clipboard", `        copy: (text) => call("clipboard.copy", String(text)),
        history: () => call("clipboard.history"),
`);
