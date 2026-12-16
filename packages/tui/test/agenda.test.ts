/**
 * @file The agenda: its day headings and date labels, overdue first, sorting, time and detail, the
 * selected and done styles, the keys over items, Enter and events, and the window over a long list.
 */
import { CustomEvent, KeyEvent, View, html } from "@lightstart/light/native/tui";
import { done, eq, ok } from "@lightstart/test/assert.ts";
import { Headless } from "@lightstart/test/headless.ts";
import type { Run } from "../line-view.ts";
import { Agenda, AgendaItem, agendaRows } from "../agenda.ts";
import { palette } from "../palette.ts";

const key = (name: string): KeyEvent => new KeyEvent(name, "", false, false, false);

const local = (year: number, month: number, date: number, hour: number, minute: number): number => {
  const utc = Date.UTC(year, month - 1, date, hour, minute, 0);
  return utc + new Date(utc).getTimezoneOffset() * 60000;
};

const lineText = (runs: Run[]): string => {
  let out = "";
  for (let i = 0; i < runs.length; i++) out += runs[i].text;
  return out;
};

const now = local(2026, 12, 16, 12, 0);
const items = (): AgendaItem[] => [
  new AgendaItem("tomorrow", "Tomorrow task", local(2026, 12, 17, 8, 30), true),
  new AgendaItem("today-done", "Done today", local(2026, 12, 16, 20, 0), false, "", true),
  new AgendaItem("overdue-old", "Old task", local(2026, 12, 15, 10, 0), true),
  new AgendaItem("today", "Today task", local(2026, 12, 16, 18, 0), true, "at home"),
  new AgendaItem("overdue-late", "Late today", local(2026, 12, 16, 9, 0), true),
  new AgendaItem("friday-2", "Friday later", local(2026, 12, 18, 11, 0)),
  new AgendaItem("friday-1", "Friday task", local(2026, 12, 18, 10, 0)),
];

const rows = agendaRows(items(), 40, now, "today", "");
const texts: string[] = [];
for (let i = 0; i < rows.length; i++) texts.push(lineText(rows[i].runs));
eq("the headings group overdue, today, tomorrow and the date", String(rows.length), "11");
eq("overdue comes first", texts[0], "Overdue");
eq("its items are sorted by due time", texts[1] + "|" + texts[2], "  10:00 Old task|  09:00 Late today");
eq("then today", texts[3], "Today");
eq("a selected timed item shows the time and detail", texts[4], "› 18:00 Today task  at home");
eq("a done item is under its day", texts[5], "  Done today");
eq("then tomorrow", texts[6], "Tomorrow");
eq("with its timed item", texts[7], "  08:30 Tomorrow task");
eq("then the date", texts[8], "12/18/2026");
eq("a day's items are sorted by time", texts[9] + "|" + texts[10], "  Friday task|  Friday later");
eq("the overdue heading uses the palette's bad color", rows[0].runs[0].fg + ":" + String(rows[0].runs[0].bold), palette.bad + ":true");
const overdueTitle = rows[1].runs.filter((r: Run): boolean => r.text === "Old task")[0];
eq("an overdue item uses the warning color", overdueTitle.fg, palette.warn);
const doneTitle = rows[5].runs.filter((r: Run): boolean => r.text === "Done today")[0];
eq("a done item is dimmed", doneTitle.fg + ":" + String(doneTitle.dim), palette.dim + ":true");
eq("the selected item is filled", rows[4].bg, palette.selectedBg);

const dayOnly = agendaRows([
  new AgendaItem("missed", "Missed", local(2026, 12, 15, 0, 0)),
  new AgendaItem("all-day", "All day", local(2026, 12, 16, 0, 0)),
  new AgendaItem("finished", "Finished", local(2026, 12, 14, 9, 0), true, "", true),
], 40, now, "", "");
const dayTexts: string[] = [];
for (let i = 0; i < dayOnly.length; i++) dayTexts.push(lineText(dayOnly[i].runs));
eq("a date without a time is overdue once its day has passed", dayTexts[0] + "|" + dayTexts[1], "Overdue|  Missed");
eq("and due all of its own day", dayTexts[2] + "|" + dayTexts[3], "Today|  All day");
eq("a done item of a past day is under Earlier, never overdue", dayTexts[4] + "|" + dayTexts[5], "Earlier|  09:00 Finished");

const elsewhere = agendaRows(items(), 40, now, "", "pt_BR.UTF-8");
eq("the date heading follows the locale", lineText(elsewhere[8].runs), "18/12/2026");

const view = new Agenda();
view.items.value = [
  new AgendaItem("a", "A", local(2026, 12, 16, 13, 0)),
  new AgendaItem("b", "B", local(2026, 12, 16, 14, 0)),
  new AgendaItem("c", "C", local(2026, 12, 17, 9, 0)),
  new AgendaItem("d", "D", local(2026, 12, 18, 9, 0)),
];
view.selected.value = "a";
view.now.value = now;
const head = new Headless(view, 40, 8);
head.paint();
view.key(key("down"));
eq("Down moves to the next item", view.selected.value, "b");
view.key(key("down"));
eq("Down skips the tomorrow heading", view.selected.value, "c");
view.key(key("down"));
eq("and moves over the next heading", view.selected.value, "d");
view.key(key("down"));
eq("Down stops at the last item", view.selected.value, "d");
view.key(key("up"));
eq("Up moves back", view.selected.value, "c");
view.key(key("home"));
eq("Home is the first item", view.selected.value, "a");
view.key(key("end"));
eq("End is the last item", view.selected.value, "d");
view.key(key("pageup"));
eq("PageUp moves over items", view.selected.value, "a");
view.key(key("pagedown"));
eq("PageDown moves over items", view.selected.value, "d");

const log: string[] = [];
view.onActivate = (id: string) => log.push("activate:" + id);
view.onSelect = (id: string) => log.push("select:" + id);
view.key(key("home"));
view.key(key("enter"));
eq("Enter activates the selected item", log.join(","), "select:a,activate:a");
eq("an unused key is not used", String(view.key(key("tab"))), "false");

const events = new Agenda();
events.items.value = [new AgendaItem("a", "A", local(2026, 12, 16, 13, 0))];
events.selected.value = "a";
events.now.value = now;
class Host extends View {
  got: string[] = [];
  inner: Agenda;
  constructor(inner: Agenda) {
    super();
    this.inner = inner;
  }
  override render(): unknown {
    return html`<box @activate=${(e: CustomEvent) => this.got.push("activate:" + String(e.detail))}>${this.inner}</box>`;
  }
}
const host = new Host(events);
const hostHead = new Headless(host, 40, 6);
hostHead.paint();
events.key(key("enter"));
eq("the view emits activate to its parent", host.got.join(","), "activate:a");
hostHead.unmount();

const many: AgendaItem[] = [];
for (let i = 0; i < 40; i++) many.push(new AgendaItem("m" + String(i), "Task " + String(i), now + (i + 1) * 60000));
const longAgenda = new Agenda();
longAgenda.items.value = many;
longAgenda.selected.value = "m0";
longAgenda.now.value = now;
const longHead = new Headless(longAgenda, 40, 4);
longHead.paint();
const firstScreen = longHead.screen().join("\n");
ok("the window shows the heading and the first items", firstScreen.indexOf("Today") >= 0 && firstScreen.indexOf("Task 0") >= 0);
ok("and not an item far down", firstScreen.indexOf("Task 39") < 0);
longAgenda.key(key("end"));
longHead.paint();
const lastScreen = longHead.screen().join("\n");
ok("End reveals the last item", lastScreen.indexOf("Task 39") >= 0);
ok("and the first item left the window", lastScreen.indexOf("Task 0 ") < 0);

head.unmount();
longHead.unmount();
done();
