/**
 * @file The slider: its track at the ends and in the middle, the keys, snapping and clamping, a
 * press and a drag on the track, the formatted value, the disabled state, and the callbacks.
 */
import { KeyEvent, MouseEvent, hitTest } from "@lightstart/light/native/tui";
import { done, eq } from "@lightstart/test/assert.ts";
import { Headless } from "@lightstart/test/headless.ts";
import { Slider } from "../slider.ts";

const key = (name: string): KeyEvent => new KeyEvent(name, "", false, false, false);

const make = (value: number, min: number, max: number, step: number, label: string, width: number): { view: Slider; head: Headless } => {
  const view = new Slider();
  view.value.value = value;
  view.min.value = min;
  view.max.value = max;
  view.step.value = step;
  view.label.value = label;
  view.box.width = width;
  const head = new Headless(view, width, 1);
  head.paint();
  return { view, head };
};

const row = (head: Headless): string => head.screen()[0].replace(/\s+$/, "");

let made = make(0, 0, 100, 1, "", 20);
eq("at the start the knob is first and the track empty", row(made.head), "●───────────────── 0");
made.view.value.value = 100;
made.head.paint();
eq("at the end the track is full", row(made.head), "━━━━━━━━━━━━━━━● 100");
made.view.value.value = 50;
made.head.paint();
eq("the knob sits at the fraction", row(made.head), "━━━━━━━━●──────── 50");
made.head.unmount();

made = make(50, 0, 100, 1, "Vol", 20);
eq("the label comes before the track", row(made.head), "Vol ━━━━━━●────── 50");
made.head.unmount();

made = make(50, 0, 100, 1, "", 20);
made.view.format = (value: number) => String(value) + "%";
made.view.$requestUpdate();
made.head.paint();
eq("the format turns the value into its text", row(made.head), "━━━━━━━━●─────── 50%");
made.head.unmount();

const changes: string[] = [];
const commits: string[] = [];
made = make(0, 0, 100, 10, "", 20);
made.view.onChange = (value: number) => changes.push(String(value));
made.view.onCommit = (value: number) => commits.push(String(value));
eq("Right steps by one step", String(made.view.key(key("right"))), "true");
eq("from zero to ten", String(made.view.value.value), "10");
eq("and commits the key change", commits.join(","), "10");
made.view.key(key("up"));
eq("Up steps too", String(made.view.value.value), "20");
made.view.key(key("left"));
made.view.key(key("down"));
eq("Left and Down step back", String(made.view.value.value), "0");
made.view.key(key("pageup"));
eq("Page Up steps ten times", String(made.view.value.value), "100");
made.view.key(key("pageup"));
eq("at the end it clamps", String(made.view.value.value), "100");
made.view.key(key("pagedown"));
eq("Page Down steps ten times back", String(made.view.value.value), "0");
made.view.key(key("end"));
eq("End goes to the maximum", String(made.view.value.value), "100");
made.view.key(key("home"));
eq("Home goes to the minimum", String(made.view.value.value), "0");
eq("every change was told", changes.join(","), "10,20,10,0,100,0,100,0");
eq("each key change committed", commits.join(","), "10,20,10,0,100,0,100,0");
eq("an unused key is not used", String(made.view.key(key("tab"))), "false");
made.head.unmount();

made = make(3, 0, 100, 5, "", 20);
made.view.key(key("right"));
eq("a step snaps the result", String(made.view.value.value), "10");
made.view.key(key("end"));
eq("End is the exact maximum", String(made.view.value.value), "100");
made.head.unmount();

made = make(0, 0, 10, 3, "", 20);
made.view.key(key("home"));
eq("Home is the exact minimum", String(made.view.value.value), "0");
made.head.unmount();

const press = (head: Headless, x: number, y: number): void => {
  const target = hitTest(head.root, x, y);
  if (target !== null) target.dispatch(new MouseEvent("mousedown", x, y, 0, false, false, false));
  head.paint();
};

made = make(0, 0, 100, 1, "", 20);
press(made.head, 17, 0);
eq("a press at the last cell is the maximum", String(made.view.value.value), "100");
press(made.head, 0, 0);
eq("a press at the first cell is the minimum", String(made.view.value.value), "0");
made.head.unmount();

made = make(0, 0, 100, 1, "", 20);
const dragChanges: string[] = [];
const dragCommits: string[] = [];
made.view.onChange = (value: number) => dragChanges.push(String(value));
made.view.onCommit = (value: number) => dragCommits.push(String(value));
const held = hitTest(made.head.root, 2, 0);
if (held !== null) held.dispatch(new MouseEvent("mousedown", 2, 0, 0, false, false, false));
made.head.paint();
if (held !== null) held.dispatch(new MouseEvent("mousemove", 4, 0, 0, false, false, false));
made.head.paint();
if (held !== null) held.dispatch(new MouseEvent("mouseup", 4, 0, 0, false, false, false));
made.head.paint();
eq("a drag sets the value where it ends", String(made.view.value.value), "25");
eq("the drag changed as it moved", dragChanges.length > 1 ? "moved" : "still", "moved");
eq("and committed once at the end", dragCommits.join(","), "25");
made.head.unmount();

made = make(50, 0, 100, 1, "Vol", 20);
press(made.head, 0, 0);
eq("a press on the label does not move the slider", String(made.view.value.value), "50");
made.head.unmount();

made = make(50, 0, 100, 1, "", 20);
made.view.disabled.value = true;
eq("a disabled slider uses no key", String(made.view.key(key("right"))), "false");
press(made.head, 17, 0);
eq("and ignores a press", String(made.view.value.value), "50");
made.head.unmount();

done();
