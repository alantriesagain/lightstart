/**
 * @file The tabs: strip and segmented rows, badges, done and close marks, the keys over the enabled
 * tabs, the presses on tabs, close marks and overflow counts, the overflow at each active position,
 * and the pure layout.
 */
import { KeyEvent, MouseEvent, hitTest } from "@lightstart/light/native/tui";
import { done, eq } from "@lightstart/test/assert.ts";
import { Headless } from "@lightstart/test/headless.ts";
import { TabItem, Tabs, layoutTabs, tabText } from "../tabs.ts";

const key = (name: string): KeyEvent => new KeyEvent(name, "", false, false, false);

const items = (): TabItem[] => [
  new TabItem("a", "Alpha"),
  new TabItem("b", "Beta", "3"),
  new TabItem("c", "Gamma", "", true),
  new TabItem("d", "Delta"),
];

const make = (list: TabItem[], active: string, width: number, variant = "strip"): { view: Tabs; head: Headless } => {
  const view = new Tabs();
  view.items.value = list;
  view.active.value = active;
  view.variant.value = variant;
  view.box.width = width;
  view.box.height = 1;
  const head = new Headless(view, width, 1);
  head.paint();
  return { view, head };
};

const strip = (head: Headless): string => head.screen()[0].replace(/\s+$/, "");

let made = make(items(), "a", 40);
eq("a strip draws each tab in its spaces, the badge after its label", strip(made.head), " Alpha  Beta 3  Gamma × Delta");
eq("and the active tab is first", made.view.active.value, "a");
eq("the tab text is the pure text", tabText(items()[2]), " Gamma ×");
made.head.unmount();

made = make(items(), "b", 40, "segmented");
eq("segmented tabs stand between separators", strip(made.head), " Alpha │ Beta 3 │ Gamma ×│ Delta");
made.head.unmount();

const marked = [new TabItem("a", "Alpha", "", false, true, true), new TabItem("b", "Beta")];
made = make(marked, "a", 30);
eq("a done tab draws the chosen mark before its label", strip(made.head), " ✓ Alpha  Beta");
made.head.unmount();

const log: string[] = [];
made = make([
  new TabItem("a", "Alpha"),
  new TabItem("b", "Beta", "", false, false),
  new TabItem("c", "Gamma"),
], "a", 40);
made.view.onChange = (value: string) => log.push("change:" + value);
eq("Right moves to the next enabled tab", String(made.view.key(key("right"))), "true");
eq("skipping the disabled one", made.view.active.value, "c");
eq("and emitting its value", log.join(","), "change:c");
log.length = 0;
made.view.key(key("right"));
eq("Right wraps to the first tab", made.view.active.value, "a");
made.view.key(key("left"));
eq("Left wraps to the last enabled tab", made.view.active.value, "c");
made.view.key(key("home"));
eq("Home goes to the first enabled tab", made.view.active.value, "a");
made.view.key(key("end"));
eq("End goes to the last enabled tab", made.view.active.value, "c");
eq("an unused key is not used", String(made.view.key(key("up"))), "false");
made.head.unmount();

made = make(items(), "a", 40);
made.view.key(key("right"));
made.view.key(key("right"));
eq("the active tab is a value", made.view.active.value, "c");
made.head.unmount();

const press = (head: Headless, x: number, y: number): void => {
  const target = hitTest(head.root, x, y);
  if (target !== null) target.dispatch(new MouseEvent("mousedown", x, y, 0, false, false, false));
  head.paint();
};

made = make(items(), "a", 40);
const closings: string[] = [];
made.view.onClose = (value: string) => closings.push(value);
press(made.head, 2, 0);
eq("a press on a tab changes it", made.view.active.value, "a");
press(made.head, 22, 0);
eq("a press on a close mark closes rather than changes", closings.join(","), "c");
eq("and leaves the active tab", made.view.active.value, "a");
press(made.head, 16, 0);
eq("a press on the tab body changes it", made.view.active.value, "c");
made.head.unmount();

made = make(items(), "a", 8);
press(made.head, 3, 0);
eq("a press on a tab after an overflow count still works", made.view.active.value, "a");
made.head.unmount();

const short = (): TabItem[] => [
  new TabItem("a", "A"),
  new TabItem("b", "B"),
  new TabItem("c", "C"),
  new TabItem("d", "D"),
  new TabItem("e", "E"),
];

made = make(short(), "a", 9);
eq("overflow with the active tab first keeps the start and counts the right", strip(made.head), " A  B  3›");
const rightPress = (): void => press(made.head, 7, 0);
rightPress();
eq("a press on the right count steps right", made.view.active.value, "b");
made.head.unmount();

made = make(short(), "c", 9);
eq("overflow with the active tab in the middle counts both sides", strip(made.head), "‹2 C   2›");
made.head.unmount();

made = make(short(), "e", 9);
eq("overflow with the active tab last keeps the end and counts the left", strip(made.head), "‹3 D  E");
press(made.head, 0, 0);
eq("a press on the left count steps left", made.view.active.value, "d");
made.head.unmount();

made = make(short(), "a", 9);
made.view.disabled.value = true;
eq("a disabled tabs uses no key", String(made.view.key(key("right"))), "false");
press(made.head, 7, 0);
eq("and ignores presses", made.view.active.value, "a");
made.head.unmount();

const layout = layoutTabs(short(), 2, 9, "strip");
eq("the pure layout keeps the active tab", String(layout.slots.length), "1");
eq("it counts the hidden left", String(layout.hiddenLeft), "2");
eq("and the hidden right", String(layout.hiddenRight), "2");
eq("the left count sits at the left edge", String(layout.leftX) + ":" + String(layout.leftWidth), "0:2");
eq("the right count sits at the right edge", String(layout.rightX) + ":" + String(layout.rightWidth), "7:2");
eq("the slot carries its index, cells and no close", String(layout.slots[0].index) + ":" + String(layout.slots[0].x) + ":" + String(layout.slots[0].width) + ":" + String(layout.slots[0].closeX), "2:2:3:-1");

const noOverflow = layoutTabs(items(), 1, 40, "strip");
eq("without overflow every tab shows", String(noOverflow.slots.length), "4");
eq("and the closable one knows its close cell", String(noOverflow.slots[2].closeX), "22");
eq("no counts are drawn", String(noOverflow.hiddenLeft) + ":" + String(noOverflow.hiddenRight), "0:0");

const empty = layoutTabs([], 0, 10, "strip");
eq("an empty row has no tabs and no counts", String(empty.slots.length) + ":" + String(empty.hiddenLeft), "0:0");

done();
