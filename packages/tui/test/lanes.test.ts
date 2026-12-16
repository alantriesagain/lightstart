/**
 * @file The lanes board: its headers with counts, stacked cards and detail lines, the shared width
 * and horizontal overflow counts, the keys across lanes and inside one, activate and move events,
 * and the pure rows.
 */
import { CustomEvent, KeyEvent, View, html } from "@lightstart/light/native/tui";
import { done, eq, ok } from "@lightstart/test/assert.ts";
import { Headless } from "@lightstart/test/headless.ts";
import type { Run } from "../line-view.ts";
import { Lane, LaneCard, LaneMove, Lanes, lanesRows } from "../lanes.ts";
import { palette } from "../palette.ts";

const key = (name: string, shift = false): KeyEvent => new KeyEvent(name, "", false, false, shift);

const lineText = (runs: Run[]): string => {
  let out = "";
  for (let i = 0; i < runs.length; i++) out += runs[i].text;
  return out;
};

const lanes = (): Lane[] => [
  new Lane("Backlog", [new LaneCard("a1", "Fix bug", "urgent"), new LaneCard("a2", "Ship")]),
  new Lane("Doing", [new LaneCard("b1", "Review", "", "cyan")]),
];

const board = lanesRows(lanes(), 33, "a1", 16);
eq("the board has a header and one row per content line", String(board.length), "4");
eq("a lane header shows its title and count", lineText(board[0].runs).slice(0, 9), "Backlog 2");
ok("the lane headers are separated", lineText(board[0].runs).indexOf("│") === 16);
eq("a card draws under its lane header", lineText(board[1].runs).slice(0, 9), "› Fix bug");
eq("its detail line follows", lineText(board[2].runs).slice(0, 10), "  urgent  ");
eq("an empty lane row is blank", lineText(board[3].runs).slice(17, 25), "        ");
const selectedTitle = board[1].runs.filter((r: Run): boolean => r.text === "Fix bug")[0];
eq("the selected card is bold and filled", String(selectedTitle.bold) + ":" + selectedTitle.bg, "true:" + palette.selectedBg);
const otherCard = board[1].runs.filter((r: Run): boolean => r.text === "Review")[0];
eq("a card's fg colors its title", otherCard.fg, "cyan");

const wide = lanesRows(
  [new Lane("L0", [new LaneCard("c0", "Zero")]), new Lane("L1", [new LaneCard("c1", "One")]), new Lane("L2", [new LaneCard("c2", "Two")]), new Lane("L3", [new LaneCard("c3", "Three")])],
  20,
  "c0",
  10,
);
const wideText = lineText(wide[0].runs);
eq("lanes that do not fit count the hidden right ones", wideText.slice(18), "3›");
const middle = lanesRows(
  [new Lane("L0", [new LaneCard("c0", "Zero")]), new Lane("L1", [new LaneCard("c1", "One")]), new Lane("L2", [new LaneCard("c2", "Two")]), new Lane("L3", [new LaneCard("c3", "Three")])],
  20,
  "c1",
  10,
);
const middleText = lineText(middle[0].runs);
eq("a lane in the middle counts both sides", middleText.slice(0, 2) + ":" + middleText.slice(18), "‹1:2›");

const view = new Lanes();
view.lanes.value = [
  new Lane("Backlog", [new LaneCard("a0", "A zero"), new LaneCard("a1", "A one")]),
  new Lane("Doing", [new LaneCard("b0", "B zero"), new LaneCard("b1", "B one"), new LaneCard("b2", "B two")]),
  new Lane("Done", [new LaneCard("c0", "C zero")]),
];
view.selected.value = "a1";
const head = new Headless(view, 50, 8);
head.paint();
eq("the first selected card starts where the prop says", view.selected.value, "a1");
view.key(key("down"));
eq("Down stops at the last card of a lane", view.selected.value, "a1");
view.key(key("up"));
eq("Up moves inside the lane", view.selected.value, "a0");
view.key(key("right"));
eq("Right moves to the same position in the next lane", view.selected.value, "b0");
view.key(key("down"));
eq("Down moves inside that lane", view.selected.value, "b1");
view.key(key("down"));
eq("and again", view.selected.value, "b2");
view.key(key("right"));
eq("Right clamps to the last card of a shorter lane", view.selected.value, "c0");
view.key(key("left"));
eq("Left moves back to the next lane's card", view.selected.value, "b0");
view.key(key("left"));
eq("and to the previous lane", view.selected.value, "a0");
view.key(key("left"));
eq("Left stays at the first lane", view.selected.value, "a0");

const log: string[] = [];
view.onActivate = (id: string) => log.push("activate:" + id);
view.onMove = (id: string, lane: string) => log.push("move:" + id + ":" + lane);
view.key(key("enter"));
eq("Enter activates the selected card", log.join(","), "activate:a0");
view.key(key("right", true));
eq("Shift+Right emits a move to the next lane", log.slice(1).join(","), "move:a0:Doing");
view.key(key("right"));
view.key(key("left", true));
eq("Shift+Left emits a move to the previous lane", log.slice(2).join(","), "move:b0:Backlog");
view.key(key("left"));
eq("Shift+Left at the first lane is not used", String(view.key(key("left", true))), "false");
eq("an unused key is not used", String(view.key(key("tab"))), "false");

const events = new Lanes();
events.lanes.value = [
  new Lane("Backlog", [new LaneCard("a0", "A zero"), new LaneCard("a1", "A one")]),
  new Lane("Doing", [new LaneCard("b0", "B zero"), new LaneCard("b1", "B one"), new LaneCard("b2", "B two")]),
  new Lane("Done", [new LaneCard("c0", "C zero")]),
];
events.selected.value = "a0";
class Host extends View {
  got: string[] = [];
  inner: Lanes;
  constructor(inner: Lanes) {
    super();
    this.inner = inner;
  }
  override render(): unknown {
    return html`<box @activate=${(e: CustomEvent) => this.got.push("activate:" + String(e.detail))} @move=${(e: CustomEvent) => this.moved(e)}>${this.inner}</box>`;
  }
  moved(e: CustomEvent): void {
    const detail = e.detail;
    if (detail instanceof LaneMove) this.got.push("move:" + detail.id + ":" + detail.lane);
  }
}
const host = new Host(events);
const hostHead = new Headless(host, 50, 8);
hostHead.paint();
events.key(key("enter"));
events.key(key("right", true));
eq("the view emits activate and move to its parent", host.got.join(","), "activate:a0,move:a0:Doing");
hostHead.unmount();

head.unmount();
done();
