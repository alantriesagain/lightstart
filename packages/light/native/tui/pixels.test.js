import { Caret, Clip, DEFAULT_STYLE, Screen, TRoot, frames, html, layout, paint, render } from "./index.ts";
import { PixelCanvas, areaChart, barText, drawText, glow, heatmap, mix, rgb, stackedArea, strip } from "./pixels.ts";
import "./dashboard.ts";
import { done, eq, eqn, ok } from "../assert.ts";

const BLACK = rgb(0, 0, 0);
const RED = rgb(220, 38, 38);
const BLUE = rgb(37, 99, 235);
const GREEN = rgb(34, 197, 94);
const WHITE = rgb(255, 255, 255);
const AMBER = rgb(245, 158, 11);

/** @param {number} c */
const red = (c) => (c >> 16) & 255;
/** @param {number} c */
const green = (c) => (c >> 8) & 255;

const canvas = new PixelCanvas(4, 2);
canvas.clear(BLACK);
canvas.set(0, 0, RED);
canvas.set(0, 1, BLUE);
canvas.set(1, 0, GREEN);
canvas.set(1, 1, GREEN);
canvas.set(2, 0, WHITE);
canvas.set(2, 1, WHITE);
canvas.set(3, 0, AMBER);
canvas.set(3, 1, BLACK);

const screen = new Screen(4, 2);
canvas.paint(screen, 0, 0);

eq("unequal pixels draw a half block", screen.rowText(0, 0, 1), "▀");
eq("an equal pair draws a space", screen.rowText(0, 1, 2), " ");
eq("the top pixel is the fg", String(screen.styleAt(0).fg), String(RED));
eq("the bottom pixel is the bg", String(screen.styleAt(0).bg), String(BLUE));
eq("an equal pair keeps its color as the bg", String(screen.styleAt(1).bg), String(GREEN));
eq("the row", screen.rowText(0), "▀  ▀");
eqn("the canvas is two pixels per cell", canvas.height, 4);
eqn("the width is the columns", canvas.width, 4);

{
  const c = new PixelCanvas(1, 1);
  c.clear(BLACK);
  c.blend(0, 0, WHITE, 0.5);
  const half = c.get(0, 0);
  eqn("blend at 0.5 mixes red", red(half), 128);
  eqn("blend at 0.5 mixes green", green(half), 128);
  eqn("blend at 0.5 mixes blue", half & 255, 128);
  eq("blend answers the truecolor", String(half), String(mix(BLACK, WHITE, 0.5)));
}

{
  const c = new PixelCanvas(5, 7);
  c.clear(0);
  drawText(c, 0, 0, "1", WHITE, 1);
  /** @type {string[]} */
  const rows = [];
  for (let y = 0; y < 7; y++) {
    let row = "";
    for (let x = 0; x < 5; x++) row += c.get(x, y) === 0 ? "." : "#";
    rows.push(row);
  }
  eq("the pixel font's 1", rows.join("\n"), "..#..\n.##..\n..#..\n..#..\n..#..\n..#..\n.###.");
}

{
  const c = new PixelCanvas(4, 3);
  const bg = BLACK;
  c.clear(bg);
  areaChart(c, 0, 0, 4, 3, [0, 1, 2, 3], 3, rgb(200, 0, 0), rgb(10, 0, 0));
  ok("a zero value leaves the bottom empty", c.get(0, 2) === bg);
  ok("a value of one fills one row", c.get(1, 2) !== bg && c.get(1, 1) === bg);
  ok("a value of two fills two rows", c.get(2, 2) !== bg && c.get(2, 1) !== bg && c.get(2, 0) === bg);
  ok("a value at the top fills the column", c.get(3, 2) !== bg && c.get(3, 1) !== bg && c.get(3, 0) !== bg);
  const top = red(c.get(3, 0));
  const mid = red(c.get(3, 1));
  const bottom = red(c.get(3, 2));
  ok("colors get brighter toward the top", top > mid && mid > bottom);
}

{
  const c = new PixelCanvas(1, 4);
  c.clear(BLACK);
  stackedArea(c, 0, 0, 1, 4, [[2], [4]], 4, [[RED, RED], [BLUE, BLUE]]);
  ok("the lower layer fills from the bottom", red(c.get(0, 3)) > 200 && (c.get(0, 3) & 255) < 60);
  ok("the next layer starts at the first layer's value", red(c.get(0, 2)) > 200);
  ok("the upper layer fills to its own value", (c.get(0, 1) & 255) > 200 && red(c.get(0, 1)) < 60);
  ok("the upper layer's top is brighter", (c.get(0, 0) & 255) >= (c.get(0, 1) & 255));
}

{
  const c = new PixelCanvas(19, 2);
  const bg = rgb(1, 2, 3);
  const dark = rgb(10, 10, 10);
  const bright = rgb(250, 250, 250);
  c.clear(bg);
  heatmap(c, 0, 0, 19, 2, [0, 0.25, 0.5, 0.75, 1], 5, 1, 1, dark, bright, 1);
  eqn("the first cell is dark", red(c.get(0, 0)), 10);
  eqn("the second cell is a step brighter", red(c.get(4, 0)), 70);
  eqn("the middle cell is the third of five steps", red(c.get(8, 0)), 130);
  eqn("the fourth cell is a step brighter", red(c.get(12, 0)), 190);
  eqn("the last cell is bright", red(c.get(16, 0)), 250);
  eqn("the gap keeps the background", c.get(3, 0), bg);
}

{
  const c = new PixelCanvas(12, 12);
  c.clear(BLACK);
  glow(c, 6, 6, 4, WHITE);
  ok("the glow is brightest at the center", red(c.get(6, 6)) > red(c.get(3, 6)));
  ok("the glow fades with distance", red(c.get(3, 6)) > red(c.get(2, 6)));
}

{
  const c = new PixelCanvas(8, 1);
  c.clear(BLACK);
  strip(c, 0, 0, 8, 1, [[0, 0, 0, 0], [4, 0, 0, 10]]);
  ok("a young mark is bright", red(c.get(0, 0)) > red(c.get(4, 0)));
  ok("a mark runs for more than one pixel", red(c.get(0, 0)) >= red(c.get(1, 0)));
}

{
  eq("a zero bar is empty", barText(0, 4), "");
  eq("half of one cell is a half block", barText(0.5, 1), "▌");
  eq("two and a quarter cells", barText(2.25, 4), "██▎");
  eq("a full bar", barText(4, 4), "████");
}

{
  const root = new TRoot();
  let changed = false;
  let calls = 0;
  let cols = 0;
  let rows = 0;
  /** @param {PixelCanvas} c */
  const draw = (c) => {
    calls++;
    cols = c.cols;
    rows = c.rows;
    c.clear(BLACK);
    c.set(0, 0, changed ? GREEN : RED);
  };
  render(html`<pixel-canvas width=4 height=2 .draw=${draw}></pixel-canvas>`, root);
  frames.flush();
  layout(root, 10, 5, DEFAULT_STYLE);
  const first = new Screen(10, 5);
  paint(root, first, new Clip(0, 0, 10, 5), DEFAULT_STYLE, new Caret(), null);
  eqn("the element called its draw callback", calls, 1);
  eqn("the canvas is the box's columns", cols, 4);
  eqn("the canvas has two pixels per row", rows, 2);
  eq("the top pixel becomes the cell's fg", String(first.styleAt(0).fg), String(RED));
  changed = true;
  const second = new Screen(10, 5);
  paint(root, second, new Clip(0, 0, 10, 5), DEFAULT_STYLE, new Caret(), null);
  eq("a second paint calls the callback again", String(second.styleAt(0).fg), String(GREEN));
  let differences = 0;
  for (let i = 0; i < first.w * first.h; i++) if (first.glyph[i] !== second.glyph[i] || first.fg[i] !== second.fg[i] || first.bg[i] !== second.bg[i]) differences++;
  eqn("one changed pixel changes one cell", differences, 1);
}

done();
