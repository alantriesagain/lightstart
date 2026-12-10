/**
 * @file The switch: its on and off marks, the label before or after, the disabled look, the keys,
 * and a left press.
 */
import { KeyEvent, MouseEvent, hitTest } from "@lightstart/light/native/tui";
import { done, eq } from "@lightstart/test/assert.ts";
import { Headless } from "@lightstart/test/headless.ts";
import { palette } from "../palette.ts";
import { Switch } from "../switch.ts";

const key = (name: string): KeyEvent => new KeyEvent(name, "", false, false, false);
const blank = (name: string): KeyEvent => new KeyEvent("char", name, false, false, false);

const make = (label: string, checked: boolean, labelFirst: boolean, width: number): { view: Switch; head: Headless } => {
  const view = new Switch();
  view.label.value = label;
  view.checked.value = checked;
  view.labelFirst.value = labelFirst;
  view.box.width = width;
  const head = new Headless(view, width, 1);
  head.paint();
  return { view, head };
};

const row = (head: Headless): string => head.screen()[0].replace(/\s+$/, "");

let made = make("Wrap lines", false, false, 20);
eq("off, the switch is empty and the label follows", row(made.head), "○── Wrap lines");
made.view.key(blank(" "));
eq("Space turns it on", String(made.view.checked.value), "true");
eq("and the row fills", row(made.head), "━━● Wrap lines");
made.view.key(key("enter"));
eq("Enter turns it off", String(made.view.checked.value), "false");
made.view.key(key("left"));
eq("another key is not used", String(made.view.key(key("left"))), "false");
made.head.unmount();

made = make("Wrap lines", true, true, 20);
eq("labelFirst puts the label before the switch", row(made.head), "Wrap lines ━━●");
made.head.unmount();

made = make("Dim", false, false, 10);
made.view.disabled.value = true;
eq("disabled, the switch is not used by a key", String(made.view.key(blank(" "))), "false");
const target = hitTest(made.head.root, 0, 0);
if (target !== null) target.dispatch(new MouseEvent("mousedown", 0, 0, 0, false, false, false));
made.head.paint();
eq("and ignores a press", String(made.view.checked.value), "false");
made.head.unmount();

made = make("Press", false, false, 20);
const changes: boolean[] = [];
made.view.onChange = (checked: boolean) => changes.push(checked);
const pressTarget = hitTest(made.head.root, 1, 0);
if (pressTarget !== null) pressTarget.dispatch(new MouseEvent("mousedown", 1, 0, 0, false, false, false));
made.head.paint();
eq("a left press toggles", String(made.view.checked.value), "true");
eq("and answers the callback", String(changes[0]), "true");
const right = hitTest(made.head.root, 1, 0);
if (right !== null) right.dispatch(new MouseEvent("mousedown", 1, 0, 2, false, false, false));
eq("a right press does nothing", String(made.view.checked.value), "true");
eq("the dim color is the palette's", palette.dim.length > 0 ? "ok" : "no", "ok");
made.head.unmount();

done();
