/**
 * @file An agenda: items grouped under day headings, overdue items first under an Overdue heading,
 * then Today, Tomorrow and the date, and done items of past days under Earlier. A date without a
 * time is due all that day, and a done item is never overdue. Done items are dimmed, the selected item is filled, and the
 * rows are windowed through a `LineView`. `now` is a prop so the headings are explicit. The keys
 * move over the items and Enter emits `activate`; `agendaRows` draws the same styled lines itself.
 */
import { View, define, html, stringWidth } from "@lightstart/light/native/tui";
import type { KeyEvent, Prop } from "@lightstart/light/native/tui";
import { day } from "./duration.ts";
import { glyphs } from "./glyphs.ts";
import { Line, LineSource, LineView } from "./line-view.ts";
import { palette } from "./palette.ts";
import { clipText } from "./text.ts";

/** One agenda item: its id, its title, its due moment, whether the time of day is shown, optional detail and done mark. */
export class AgendaItem {
  id: string;
  title: string;
  due: number;
  hasTime: boolean;
  detail: string;
  done: boolean;

  constructor(id: string, title: string, due: number, hasTime = false, detail = "", done = false) {
    this.id = id;
    this.title = title;
    this.due = due;
    this.hasTime = hasTime;
    this.detail = detail;
    this.done = done;
  }
}

class AgendaEntry {
  heading: boolean;
  text: string;
  item: AgendaItem | null;
  overdue: boolean;

  constructor(heading: boolean, text: string, item: AgendaItem | null, overdue: boolean) {
    this.heading = heading;
    this.text = text;
    this.item = item;
    this.overdue = overdue;
  }
}

const dayIndex = (ms: number): number => {
  const offset = new Date(ms).getTimezoneOffset() * 60000;
  return Math.floor((ms - offset) / 86400000);
};

const pad2 = (n: number): string => (n < 10 ? "0" : "") + String(n);

const byDue = (a: AgendaItem, b: AgendaItem): number => (a.due < b.due ? -1 : a.due > b.due ? 1 : 0);

const buildEntries = (items: AgendaItem[], now: number, locale: string): AgendaEntry[] => {
  const today = dayIndex(now);
  const overdue: AgendaItem[] = [];
  const todayItems: AgendaItem[] = [];
  const tomorrowItems: AgendaItem[] = [];
  const future: AgendaItem[] = [];
  const earlier: AgendaItem[] = [];
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    const index = dayIndex(item.due);
    // A date without a time is due all that day; a done item is never overdue.
    const past = item.hasTime ? item.due < now : index < today;
    if (past && !item.done) {
      overdue.push(item);
      continue;
    }
    if (index < today) earlier.push(item);
    else if (index === today) todayItems.push(item);
    else if (index === today + 1) tomorrowItems.push(item);
    else future.push(item);
  }
  overdue.sort(byDue);
  todayItems.sort(byDue);
  tomorrowItems.sort(byDue);
  future.sort(byDue);
  const entries: AgendaEntry[] = [];
  if (overdue.length > 0) {
    entries.push(new AgendaEntry(true, "Overdue", null, true));
    for (let i = 0; i < overdue.length; i++) entries.push(new AgendaEntry(false, "", overdue[i], true));
  }
  if (todayItems.length > 0) {
    entries.push(new AgendaEntry(true, "Today", null, false));
    for (let i = 0; i < todayItems.length; i++) entries.push(new AgendaEntry(false, "", todayItems[i], false));
  }
  if (tomorrowItems.length > 0) {
    entries.push(new AgendaEntry(true, "Tomorrow", null, false));
    for (let i = 0; i < tomorrowItems.length; i++) entries.push(new AgendaEntry(false, "", tomorrowItems[i], false));
  }
  let at = 0;
  while (at < future.length) {
    const label = day(future[at].due, locale);
    const index = dayIndex(future[at].due);
    entries.push(new AgendaEntry(true, label, null, false));
    while (at < future.length && dayIndex(future[at].due) === index) {
      entries.push(new AgendaEntry(false, "", future[at], false));
      at++;
    }
  }
  if (earlier.length > 0) {
    earlier.sort(byDue);
    entries.push(new AgendaEntry(true, "Earlier", null, false));
    for (let i = 0; i < earlier.length; i++) entries.push(new AgendaEntry(false, "", earlier[i], false));
  }
  return entries;
};

const addClipped = (line: Line, text: string, fg: string, room: number, bold: boolean, dim: boolean): number => {
  if (room <= 0 || text.length === 0) return 0;
  const clipped = clipText(text, room);
  if (clipped.length === 0) return 0;
  const run = line.add(clipped, fg);
  run.bold = bold;
  run.dim = dim;
  return stringWidth(clipped);
};

const headingLine = (entry: AgendaEntry, width: number): Line => {
  const line = new Line();
  if (width <= 0) return line;
  addClipped(line, entry.text, entry.overdue ? palette.bad : palette.link, width, true, false);
  return line;
};

const itemLine = (entry: AgendaEntry, width: number, selected: boolean, overdue: boolean): Line => {
  const line = new Line();
  const item = entry.item;
  if (item === null || width <= 0) return line;
  if (selected) line.bg = palette.selectedBg;
  const markWidth = stringWidth(glyphs.cursor);
  const prefix = (selected ? glyphs.cursor : " ".repeat(markWidth)) + " ";
  const prefixWidth = markWidth + 1;
  let used = 0;
  if (width >= prefixWidth) {
    used += addClipped(line, prefix, palette.dim, width, false, false);
  } else {
    addClipped(line, prefix, palette.dim, width, false, false);
    line.tag = item.id;
    return line;
  }
  const fg = item.done ? palette.dim : overdue ? palette.warn : palette.paneText;
  if (item.hasTime) {
    const d = new Date(item.due);
    const time = pad2(d.getHours()) + ":" + pad2(d.getMinutes()) + " ";
    used += addClipped(line, time, palette.dim, width - used, false, item.done);
  }
  used += addClipped(line, item.title, fg, width - used, false, item.done);
  if (item.detail.length > 0 && width - used > 2) {
    used += addClipped(line, "  ", palette.dim, width - used, false, item.done);
    addClipped(line, item.detail, palette.dim, width - used, false, true);
  }
  line.tag = item.id;
  return line;
};

const entryLine = (entry: AgendaEntry, width: number, selectedId: string): Line => {
  if (entry.heading) return headingLine(entry, width);
  const item = entry.item;
  if (item === null) return new Line();
  return itemLine(entry, width, item.id === selectedId, entry.overdue);
};

/** All the styled lines of an agenda in `width`: the day headings and the items under them. */
export const agendaRows = (items: AgendaItem[], width: number, now: number, selectedId = "", locale = ""): Line[] => {
  const entries = buildEntries(items, now, locale);
  const lines: Line[] = [];
  for (let i = 0; i < entries.length; i++) lines.push(entryLine(entries[i], width, selectedId));
  return lines;
};

class AgendaLines extends LineSource {
  private agenda: Agenda;

  constructor(agenda: Agenda) {
    super();
    this.agenda = agenda;
  }

  count(): number {
    return this.agenda.entryCount();
  }

  line(index: number, _width: number): Line {
    return this.agenda.lineAt(index);
  }
}

export class Agenda extends View {
  items: Prop<AgendaItem[]>;
  selected: Prop<string>;
  now: Prop<number>;
  locale: Prop<string>;
  onActivate: ((id: string) => void) | null;
  onSelect: ((id: string) => void) | null;

  private list: LineView;
  private lines: AgendaLines;
  private lastItems: AgendaItem[] | null;
  private lastSelected: string;
  private lastNow: number;
  private lastLocale: string;

  constructor() {
    super();
    this.items = this.prop<AgendaItem[]>("items", [] as AgendaItem[]);
    this.selected = this.prop<string>("selected", "");
    this.now = this.prop<number>("now", Date.now());
    this.locale = this.prop<string>("locale", "");
    this.onActivate = null;
    this.onSelect = null;
    this.lastItems = null;
    this.lastSelected = "";
    this.lastNow = -1;
    this.lastLocale = "";
    this.box.flex = 1;
    this.list = new LineView();
    this.lines = new AgendaLines(this);
    this.list.setSource(this.lines);
  }

  private entries(): AgendaEntry[] {
    return buildEntries(this.items.value, this.now.value, this.locale.value);
  }

  /** The number of heading and item lines. */
  entryCount(): number {
    return this.entries().length;
  }

  /** Styled line `index` of the agenda at `width`. */
  lineAt(index: number, width = 0): Line {
    const entries = this.entries();
    if (index < 0 || index >= entries.length) return new Line();
    return entryLine(entries[index], width > 0 ? width : this.list.cols, this.selected.value);
  }

  private currentEntry(entries: AgendaEntry[]): number {
    const id = this.selected.value;
    if (id.length > 0) {
      for (let i = 0; i < entries.length; i++) {
        const item = entries[i].item;
        if (!entries[i].heading && item !== null && item.id === id) return i;
      }
    }
    for (let i = 0; i < entries.length; i++) if (!entries[i].heading) return i;
    return -1;
  }

  private stepEntry(entries: AgendaEntry[], from: number, delta: number, steps: number): number {
    let at = from;
    let moved = 0;
    while (moved < steps) {
      let next = at + delta;
      while (next >= 0 && next < entries.length && entries[next].heading) next += delta;
      if (next < 0 || next >= entries.length) break;
      at = next;
      moved++;
    }
    return at;
  }

  private firstEntry(entries: AgendaEntry[]): number {
    for (let i = 0; i < entries.length; i++) if (!entries[i].heading) return i;
    return -1;
  }

  private lastEntry(entries: AgendaEntry[]): number {
    for (let i = entries.length - 1; i >= 0; i--) if (!entries[i].heading) return i;
    return -1;
  }

  private moveTo(index: number, entries: AgendaEntry[]): void {
    if (index < 0 || index >= entries.length || entries[index].heading) return;
    const item = entries[index].item;
    if (item === null) return;
    if (this.selected.value !== item.id) {
      this.selected.value = item.id;
      this.$emit("select", item.id);
      if (this.onSelect !== null) this.onSelect(item.id);
    }
    this.list.reveal(index, false);
  }

  /** Handle a key, answering whether it was used. */
  key(e: KeyEvent): boolean {
    const entries = this.entries();
    const at = this.currentEntry(entries);
    if (at < 0) return false;
    const page = Math.max(1, this.list.rows);
    switch (e.key) {
      case "up":
        this.moveTo(this.stepEntry(entries, at, -1, 1), entries);
        return true;
      case "down":
        this.moveTo(this.stepEntry(entries, at, 1, 1), entries);
        return true;
      case "pageup":
        this.moveTo(this.stepEntry(entries, at, -1, page), entries);
        return true;
      case "pagedown":
        this.moveTo(this.stepEntry(entries, at, 1, page), entries);
        return true;
      case "home":
        this.moveTo(this.firstEntry(entries), entries);
        return true;
      case "end":
        this.moveTo(this.lastEntry(entries), entries);
        return true;
      case "enter": {
        const item = entries[at].item;
        if (item === null) return false;
        this.$emit("activate", item.id);
        if (this.onActivate !== null) this.onActivate(item.id);
        return true;
      }
      default:
        return false;
    }
  }

  private sync(): void {
    const items = this.items.value;
    const selected = this.selected.value;
    const now = this.now.value;
    const locale = this.locale.value;
    const changed =
      items !== this.lastItems || selected !== this.lastSelected || now !== this.lastNow || locale !== this.lastLocale;
    this.lastItems = items;
    this.lastSelected = selected;
    this.lastNow = now;
    this.lastLocale = locale;
    if (changed) this.list.refresh();
  }

  override render(): unknown {
    this.sync();
    return html`<box flex=1>${this.list}</box>`;
  }
}

define("tui-agenda", Agenda);
