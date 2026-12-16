/**
 * @file Lanes: a board of named lanes side by side, each with its count and stacked cards. Lanes
 * share the width and keep a minimum lane width; lanes that do not fit scroll horizontally with an
 * edge count each side. The keys move the selected card across lanes and inside one, Enter activates
 * it, and Shift+Left or Shift+Right emits `move` with the card and the target lane for the app to
 * apply. `lanesRows` lays out the styled lines for an app that draws them itself.
 */
import { View, define, html, stringWidth } from "@lightstart/light/native/tui";
import type { KeyEvent, Prop } from "@lightstart/light/native/tui";
import { glyphs } from "./glyphs.ts";
import { Line, LineSource, LineView } from "./line-view.ts";
import { palette } from "./palette.ts";
import { clipText } from "./text.ts";

/** One card: its id, its title, its optional detail line and its optional color. */
export class LaneCard {
  id: string;
  title: string;
  detail: string;
  fg: string;

  constructor(id: string, title: string, detail = "", fg = "") {
    this.id = id;
    this.title = title;
    this.detail = detail;
    this.fg = fg;
  }
}

/** What a move event carries: the card's id and the title of the lane it moves to. */
export class LaneMove {
  id: string;
  lane: string;

  constructor(id: string, lane: string) {
    this.id = id;
    this.lane = lane;
  }
}

/** One lane: its title and its cards. */
export class Lane {
  title: string;
  cards: LaneCard[];

  constructor(title: string, cards: LaneCard[] = [] as LaneCard[]) {
    this.title = title;
    this.cards = cards;
  }
}

class LaneLayout {
  lo: number;
  hi: number;
  laneWidth: number;
  leftCount: number;
  rightCount: number;
  leftWidth: number;
  rightWidth: number;

  constructor() {
    this.lo = 0;
    this.hi = -1;
    this.laneWidth = 0;
    this.leftCount = 0;
    this.rightCount = 0;
    this.leftWidth = 0;
    this.rightWidth = 0;
  }
}

const laneGap = 1;

const leftMark = (count: number): string => glyphs.moreLeft + String(count);
const rightMark = (count: number): string => String(count) + glyphs.moreRight;

const cardLines = (lane: Lane): number => {
  let count = 0;
  for (let i = 0; i < lane.cards.length; i++) count += 1 + (lane.cards[i].detail.length > 0 ? 1 : 0);
  return count;
};

const selectedLane = (lanes: Lane[], selectedId: string): number => {
  if (selectedId.length > 0) {
    for (let i = 0; i < lanes.length; i++) {
      for (let j = 0; j < lanes[i].cards.length; j++) if (lanes[i].cards[j].id === selectedId) return i;
    }
  }
  for (let i = 0; i < lanes.length; i++) if (lanes[i].cards.length > 0) return i;
  return 0;
};

const computeLayout = (lanes: Lane[], width: number, selectedId: string, minLaneWidth: number): LaneLayout => {
  const out = new LaneLayout();
  const count = lanes.length;
  if (count === 0 || width <= 0) return out;
  const minWidth = minLaneWidth > 0 ? Math.floor(minLaneWidth) : 1;
  const active = selectedLane(lanes, selectedId);
  const fits = (lo: number, hi: number): boolean => {
    const visible = hi - lo + 1;
    let used = visible * minWidth + (visible - 1) * laneGap;
    if (lo > 0) used += stringWidth(leftMark(lo));
    if (hi < count - 1) used += stringWidth(rightMark(count - 1 - hi));
    return used <= width;
  };
  let lo = active;
  let hi = active;
  let grew = true;
  while (grew) {
    grew = false;
    if (hi + 1 < count && fits(lo, hi + 1)) {
      hi++;
      grew = true;
    } else if (lo - 1 >= 0 && fits(lo - 1, hi)) {
      lo--;
      grew = true;
    }
  }
  out.lo = lo;
  out.hi = hi;
  out.leftCount = lo;
  out.rightCount = count - 1 - hi;
  out.leftWidth = lo > 0 ? stringWidth(leftMark(lo)) : 0;
  out.rightWidth = hi < count - 1 ? stringWidth(rightMark(count - 1 - hi)) : 0;
  const visible = hi - lo + 1;
  const available = width - out.leftWidth - out.rightWidth - (visible - 1) * laneGap;
  const each = Math.floor(available / visible);
  out.laneWidth = each > 0 ? each : 1;
  return out;
};

const pushRun = (line: Line, text: string, fg: string, bold: boolean, dim: boolean, bg: string): void => {
  if (text.length === 0) return;
  const run = line.add(text, fg);
  run.bold = bold;
  run.dim = dim;
  if (bg.length > 0) run.bg = bg;
};

const padLane = (line: Line, used: number, laneWidth: number, bg: string): void => {
  if (used >= laneWidth) return;
  pushRun(line, " ".repeat(laneWidth - used), "", false, false, bg);
};

const headerPart = (lane: Lane, laneWidth: number): Line => {
  const line = new Line();
  if (laneWidth <= 0) return line;
  const text = lane.title + " " + String(lane.cards.length);
  const clipped = clipText(text, laneWidth);
  pushRun(line, clipped, palette.paneText, true, false, "");
  padLane(line, stringWidth(clipped), laneWidth, "");
  return line;
};

const cardPart = (lane: Lane, contentRow: number, laneWidth: number, selectedId: string): Line => {
  const line = new Line();
  if (laneWidth <= 0) return line;
  const mark = glyphs.cursor;
  const markWidth = stringWidth(mark);
  const prefixWidth = markWidth + 1;
  let at = 0;
  for (let i = 0; i < lane.cards.length; i++) {
    const card = lane.cards[i];
    const selected = card.id === selectedId;
    const bg = selected ? palette.selectedBg : "";
    if (contentRow === at) {
      const prefix = (selected ? mark : " ".repeat(markWidth)) + " ";
      const room = laneWidth - stringWidth(prefix);
      pushRun(line, clipText(prefix, laneWidth), palette.dim, false, false, bg);
      let used = Math.min(laneWidth, prefixWidth);
      if (room > 0) {
        const title = clipText(card.title, room);
        const fg = card.fg.length > 0 ? card.fg : palette.paneText;
        pushRun(line, title, fg, selected, false, bg);
        used += stringWidth(title);
      }
      padLane(line, used, laneWidth, bg);
      return line;
    }
    at++;
    if (card.detail.length > 0) {
      if (contentRow === at) {
        const prefix = " ".repeat(markWidth) + " ";
        const room = laneWidth - stringWidth(prefix);
        pushRun(line, clipText(prefix, laneWidth), palette.dim, false, true, bg);
        let used = Math.min(laneWidth, prefixWidth);
        if (room > 0) {
          const detail = clipText(card.detail, room);
          pushRun(line, detail, palette.dim, false, true, bg);
          used += stringWidth(detail);
        }
        padLane(line, used, laneWidth, bg);
        return line;
      }
      at++;
    }
  }
  padLane(line, 0, laneWidth, "");
  return line;
};

const boardRow = (lanes: Lane[], layout: LaneLayout, row: number, selectedId: string, width: number): Line => {
  const line = new Line();
  if (layout.hi < layout.lo) return line;
  if (layout.leftCount > 0) pushRun(line, leftMark(layout.leftCount), palette.dim, false, false, "");
  for (let li = layout.lo; li <= layout.hi; li++) {
    if (li > layout.lo) pushRun(line, glyphs.separator, palette.dim, false, false, "");
    const part = row === 0 ? headerPart(lanes[li], layout.laneWidth) : cardPart(lanes[li], row - 1, layout.laneWidth, selectedId);
    for (let r = 0; r < part.runs.length; r++) line.runs.push(part.runs[r]);
  }
  if (layout.rightCount > 0) {
    const target = width - layout.rightWidth;
    let used = 0;
    for (let i = 0; i < line.runs.length; i++) used += stringWidth(line.runs[i].text);
    if (used < target) pushRun(line, " ".repeat(target - used), "", false, false, "");
    pushRun(line, rightMark(layout.rightCount), palette.dim, false, false, "");
  }
  return line;
};

const contentHeight = (lanes: Lane[], layout: LaneLayout): number => {
  let height = 0;
  for (let i = layout.lo; i <= layout.hi; i++) {
    const lines = cardLines(lanes[i]);
    if (lines > height) height = lines;
  }
  return height;
};

/** All the styled lines of a lanes board in `width`: the lane headers, then the stacked cards. */
export const lanesRows = (lanes: Lane[], width: number, selectedId = "", minLaneWidth = 16): Line[] => {
  const layout = computeLayout(lanes, width, selectedId, minLaneWidth);
  const lines: Line[] = [];
  if (layout.hi < layout.lo) return lines;
  const height = contentHeight(lanes, layout);
  for (let row = 0; row <= height; row++) lines.push(boardRow(lanes, layout, row, selectedId, width));
  return lines;
};

class LanesLines extends LineSource {
  private lanes: Lanes;
  private width: number;

  constructor(lanes: Lanes) {
    super();
    this.lanes = lanes;
    this.width = 0;
  }

  prepare(width: number): void {
    this.width = width;
  }

  count(): number {
    return this.lanes.rowCount(this.width);
  }

  line(index: number, width: number): Line {
    return this.lanes.rowLine(index, width);
  }
}

export class Lanes extends View {
  lanes: Prop<Lane[]>;
  selected: Prop<string>;
  minLaneWidth: Prop<number>;
  onActivate: ((id: string) => void) | null;
  onMove: ((id: string, lane: string) => void) | null;
  onSelect: ((id: string) => void) | null;

  private list: LineView;
  private lines: LanesLines;
  private lastLanes: Lane[] | null;
  private lastSelected: string;
  private lastMin: number;

  constructor() {
    super();
    this.lanes = this.prop<Lane[]>("lanes", [] as Lane[]);
    this.selected = this.prop<string>("selected", "");
    this.minLaneWidth = this.prop<number>("minlanewidth", 16);
    this.onActivate = null;
    this.onMove = null;
    this.onSelect = null;
    this.lastLanes = null;
    this.lastSelected = "";
    this.lastMin = 16;
    this.box.flex = 1;
    this.list = new LineView();
    this.lines = new LanesLines(this);
    this.list.setSource(this.lines);
  }

  /** The line count of the board at `width`, headers included. */
  rowCount(width: number): number {
    const lanes = this.lanes.value;
    const layout = computeLayout(lanes, width, this.selected.value, this.minLaneWidth.value);
    if (layout.hi < layout.lo) return 0;
    return 1 + contentHeight(lanes, layout);
  }

  /** Styled line `index` of the board at `width`. */
  rowLine(index: number, width: number): Line {
    const lanes = this.lanes.value;
    const layout = computeLayout(lanes, width, this.selected.value, this.minLaneWidth.value);
    if (layout.hi < layout.lo) return new Line();
    return boardRow(lanes, layout, index, this.selected.value, width);
  }

  private locate(lanes: Lane[]): LanePosition {
    const id = this.selected.value;
    if (id.length > 0) {
      for (let i = 0; i < lanes.length; i++) {
        for (let j = 0; j < lanes[i].cards.length; j++) {
          if (lanes[i].cards[j].id === id) return new LanePosition(i, j);
        }
      }
    }
    for (let i = 0; i < lanes.length; i++) {
      if (lanes[i].cards.length > 0) return new LanePosition(i, 0);
    }
    return new LanePosition(-1, -1);
  }

  private lineOf(lanes: Lane[], lane: number, card: number): number {
    let line = 1;
    for (let i = 0; i < card; i++) line += 1 + (lanes[lane].cards[i].detail.length > 0 ? 1 : 0);
    return line;
  }

  private select(lanes: Lane[], lane: number, card: number): void {
    if (lane < 0 || lane >= lanes.length) return;
    const cards = lanes[lane].cards;
    if (card < 0 || card >= cards.length) return;
    const id = cards[card].id;
    if (this.selected.value !== id) {
      this.selected.value = id;
      this.$emit("select", id);
      if (this.onSelect !== null) this.onSelect(id);
    }
    this.list.reveal(this.lineOf(lanes, lane, card), false);
  }

  private neighbor(lanes: Lane[], lane: number, delta: number): number {
    let next = lane + delta;
    while (next >= 0 && next < lanes.length) {
      if (lanes[next].cards.length > 0) return next;
      next += delta;
    }
    return -1;
  }

  /** Handle a key, answering whether it was used. */
  key(e: KeyEvent): boolean {
    const lanes = this.lanes.value;
    if (lanes.length === 0) return false;
    const pos = this.locate(lanes);
    if (pos.lane < 0 || pos.card < 0) return false;
    if (e.shift && (e.key === "left" || e.key === "right")) {
      const target = pos.lane + (e.key === "left" ? -1 : 1);
      if (target < 0 || target >= lanes.length) return false;
      const card = lanes[pos.lane].cards[pos.card];
      const lane = lanes[target].title;
      this.$emit("move", new LaneMove(card.id, lane));
      if (this.onMove !== null) this.onMove(card.id, lane);
      return true;
    }
    switch (e.key) {
      case "up":
        if (pos.card > 0) this.select(lanes, pos.lane, pos.card - 1);
        return true;
      case "down":
        if (pos.card < lanes[pos.lane].cards.length - 1) this.select(lanes, pos.lane, pos.card + 1);
        return true;
      case "left": {
        const target = this.neighbor(lanes, pos.lane, -1);
        if (target >= 0) {
          const card = Math.min(pos.card, lanes[target].cards.length - 1);
          this.select(lanes, target, card);
        }
        return true;
      }
      case "right": {
        const target = this.neighbor(lanes, pos.lane, 1);
        if (target >= 0) {
          const card = Math.min(pos.card, lanes[target].cards.length - 1);
          this.select(lanes, target, card);
        }
        return true;
      }
      case "enter": {
        const card = lanes[pos.lane].cards[pos.card];
        this.$emit("activate", card.id);
        if (this.onActivate !== null) this.onActivate(card.id);
        return true;
      }
      default:
        return false;
    }
  }

  private sync(): void {
    const lanes = this.lanes.value;
    const selected = this.selected.value;
    const min = this.minLaneWidth.value;
    const changed = lanes !== this.lastLanes || selected !== this.lastSelected || min !== this.lastMin;
    this.lastLanes = lanes;
    this.lastSelected = selected;
    this.lastMin = min;
    if (changed) this.list.refresh();
  }

  override render(): unknown {
    this.sync();
    return html`<box flex=1>${this.list}</box>`;
  }
}

class LanePosition {
  lane: number;
  card: number;

  constructor(lane: number, card: number) {
    this.lane = lane;
    this.card = card;
  }

}

define("tui-lanes", Lanes);
