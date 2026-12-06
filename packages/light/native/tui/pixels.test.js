import { Screen } from "./screen.ts";
import { PixelCanvas, areaChart, drawText, mix, rgb } from "./pixels.ts";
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

done();
