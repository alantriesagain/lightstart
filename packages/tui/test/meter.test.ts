/**
 * @file The meter: its cells at the ends, at fractions and out of range, the eighth-cell partial
 * cell, the ASCII stand-ins, the styled runs, the level colors, and the view's label and percent.
 */
import { done, eq } from "@lightstart/test/assert.ts";
import { Headless } from "@lightstart/test/headless.ts";
import { glyphs } from "../glyphs.ts";
import { Meter, levelColor, meterCells, meterRuns } from "../meter.ts";
import { palette } from "../palette.ts";

eq("no fill is all empty cells", meterCells(0, 4), "    ");
eq("a full bar is all full cells", meterCells(1, 4), "████");
eq("half fills half the cells", meterCells(0.5, 4), "██  ");
eq("a partial cell falls mid-cell", meterCells(0.5, 3), "█▌ ");
eq("below zero is empty", meterCells(-1, 3), "   ");
eq("above one is full", meterCells(2, 3), "███");
eq("no cells draws nothing", meterCells(0.5, 0), "");

const runs = meterRuns(0.5, 4, "red", "track");
eq("the runs split into the full and empty cells", String(runs.length), "2");
eq("the full cells carry the bar color on the track", runs[0].text + ":" + runs[0].fg + ":" + runs[0].bg, "██:red:track");
eq("the empty cells show only the track", runs[1].text + ":" + runs[1].fg + ":" + runs[1].bg, "  ::track");
const partial = meterRuns(0.5, 3, "red", "track");
eq("the partial cell is its own run", String(partial.length) + ":" + partial[1].text, "3:▌");

eq("low is ok", levelColor(0.2), palette.ok);
eq("the warning band", levelColor(0.6), palette.warn);
eq("the bad band", levelColor(0.9), palette.bad);
eq("the bands can move", levelColor(0.4, 0.3, 0.6), palette.warn);
eq("the warning band includes its edge", levelColor(0.5), palette.warn);
eq("the bad band includes its edge", levelColor(0.8), palette.bad);

glyphs.useAscii();
eq("ASCII rounds down below half a cell", meterCells(0.6, 4), "##--");
eq("ASCII rounds up from half a cell", meterCells(0.7, 4), "###-");
eq("ASCII has no partial cell", meterCells(0.5, 3), "##-");
glyphs.useUnicode();
eq("Unicode is back", meterCells(0.5, 3), "█▌ ");

const make = (value: number, label: string, showValue: boolean, width: number): { view: Meter; head: Headless } => {
  const view = new Meter();
  view.value.value = value;
  view.label.value = label;
  view.showValue.value = showValue;
  view.box.width = width;
  const head = new Headless(view, width, 1);
  head.paint();
  return { view, head };
};

const row = (head: Headless): string => head.screen()[0].replace(/\s+$/, "");

let made = make(50, "", false, 20);
eq("the bar fills half the width", row(made.head), "██████████");
made.view.value.value = 100;
made.head.paint();
eq("a full value fills the bar", row(made.head), "████████████████████");
made.view.value.value = 0;
made.head.paint();
eq("a zero value is empty", row(made.head), "");
made.view.disabled.value = true;
made.head.paint();
eq("disabled draws the same text", row(made.head), "");
made.head.unmount();

made = make(50, "Use", false, 20);
eq("the label comes before the bar", row(made.head), "Use ████████");
made.head.unmount();

made = make(50, "", true, 20);
eq("the percent follows the bar", row(made.head), "████████         50%");
made.view.value.value = 33;
made.head.paint();
eq("the percent rounds", row(made.head), "█████▎           33%");
made.head.unmount();

made = make(50, "", true, 20);
made.view.min.value = 50;
made.view.max.value = 150;
made.view.value.value = 100;
made.head.paint();
eq("a value is read inside its range", row(made.head), "████████         50%");
made.head.unmount();

done();
