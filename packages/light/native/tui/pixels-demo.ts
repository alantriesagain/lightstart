/**
 * @file A full-screen dashboard on light's terminal: four tiles with a label,
 * a big number in the pixel font and a sparkline, over a wide stacked area
 * chart that moves a sample left every 100 ms. Run with
 * `node --experimental-strip-types packages/light/native/tui/pixels-demo.ts`,
 * or build it with scriptc like the other native programs. Ctrl+C quits.
 */
import { Screen, diffScreens } from "./screen.ts";
import { COLOR_DEFAULT, Style } from "./style.ts";
import { Terminal } from "./terminal.ts";
import { PixelCanvas, areaChart, drawText, rgb, textHeight, textWidth } from "./pixels.ts";

const BG = rgb(16, 19, 27);
const LABEL = rgb(148, 163, 184);
const NUMBER = rgb(241, 245, 249);
const AXIS = rgb(100, 116, 139);

const BLUE_TOP = rgb(122, 162, 247);
const BLUE_BOTTOM = rgb(30, 58, 138);
const TEAL_TOP = rgb(45, 212, 191);
const TEAL_BOTTOM = rgb(17, 94, 89);
const AMBER_TOP = rgb(251, 191, 36);
const AMBER_BOTTOM = rgb(120, 53, 15);
const RED_TOP = rgb(248, 113, 113);
const RED_BOTTOM = rgb(127, 29, 29);

class Random {
  state: number;

  constructor(seed: number) {
    this.state = seed >>> 0;
  }

  next(): number {
    this.state = (Math.imul(this.state, 1664525) + 1013904223) >>> 0;
    return this.state / 4294967296;
  }
}

const formatNumber = (value: number, decimals: number, group: boolean): string => {
  let scale = 1;
  for (let i = 0; i < decimals; i++) scale *= 10;
  const rounded = Math.round(Math.abs(value) * scale);
  const whole = Math.floor(rounded / scale);
  let fraction = String(rounded - whole * scale);
  while (fraction.length < decimals) fraction = "0" + fraction;
  let wholeText = String(whole);
  if (group) {
    let grouped = "";
    for (let i = 0; i < wholeText.length; i++) {
      if (i > 0 && (wholeText.length - i) % 3 === 0) grouped += ",";
      grouped += wholeText.charAt(i);
    }
    wholeText = grouped;
  }
  return (value < 0 ? "-" : "") + wholeText + (decimals > 0 ? "." + fraction : "");
};

class Tile {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  decimals: number;
  group: boolean;
  colorTop: number;
  colorBottom: number;
  samples: number[];

  constructor(label: string, value: number, min: number, max: number, step: number, decimals: number, group: boolean, colorTop: number, colorBottom: number) {
    this.label = label;
    this.value = value;
    this.min = min;
    this.max = max;
    this.step = step;
    this.decimals = decimals;
    this.group = group;
    this.colorTop = colorTop;
    this.colorBottom = colorBottom;
    this.samples = [];
    for (let i = 0; i < 48; i++) this.samples.push(this.normalized());
  }

  normalized(): number {
    return (this.value - this.min) / (this.max - this.min);
  }

  tick(rng: Random): void {
    this.value += (rng.next() - 0.5) * this.step;
    if (this.value < this.min) this.value = this.min;
    if (this.value > this.max) this.value = this.max;
    this.samples.push(this.normalized());
    if (this.samples.length > 240) this.samples.shift();
  }

  text(): string {
    return formatNumber(this.value, this.decimals, this.group);
  }
}

const rng = new Random(0x51ed270b);
const tiles: Tile[] = [
  new Tile("Turns /h", 1708, 1200, 2400, 90, 0, true, BLUE_TOP, BLUE_BOTTOM),
  new Tile("Cache hit %", 63.2, 40, 90, 4, 1, false, TEAL_TOP, TEAL_BOTTOM),
  new Tile("p99 turn s", 184, 80, 320, 18, 0, false, AMBER_TOP, AMBER_BOTTOM),
  new Tile("Errors %", 0.26, 0, 2, 0.16, 2, false, RED_TOP, RED_BOTTOM),
];

const tealValues: number[] = [];
const combinedValues: number[] = [];
let teal = 34;
let extra = 24;
for (let i = 0; i < 200; i++) {
  teal = Math.max(8, Math.min(70, teal + (rng.next() - 0.5) * 8));
  extra = Math.max(8, Math.min(60, extra + (rng.next() - 0.5) * 7));
  tealValues.push(teal);
  combinedValues.push(Math.min(100, teal + extra));
}

const putText = (screen: Screen, x: number, y: number, text: string, fg: number, bg: number): void => {
  const style = new Style(fg, bg, 0);
  for (let i = 0; i < text.length; i++) screen.put(x + i, y, text.charAt(i), 1, style);
};

const term = new Terminal();
if (!term.isTTY) {
  console.error("pixels-demo: needs an interactive terminal");
  process.exit(2);
}

let screen = new Screen(term.cols, term.rows);
let front = new Screen(term.cols, term.rows);
let running = true;

const draw = (): void => {
  if (term.cols !== screen.w || term.rows !== screen.h) {
    screen = new Screen(term.cols, term.rows);
    front = new Screen(term.cols, term.rows);
  }
  const cols = screen.w;
  const rows = screen.h;
  screen.fill(0, 0, cols, rows, new Style(COLOR_DEFAULT, BG, 0));
  const tileW = Math.floor(cols / 4);
  if (tileW < 4 || rows < 6) return;

  const headerRows = Math.min(rows - 3, 16);
  const chartTop = headerRows + 1;
  const chartH = rows - chartTop - 1;
  const chartX = 7;
  const chartW = cols - chartX - 1;

  if (chartH > 1 && chartW > 1) {
    const chart = new PixelCanvas(cols, rows);
    chart.clear(BG);
    areaChart(chart, chartX, chartTop * 2, chartW, chartH * 2, combinedValues, 100, BLUE_TOP, BLUE_BOTTOM);
    areaChart(chart, chartX, chartTop * 2, chartW, chartH * 2, tealValues, 100, TEAL_TOP, TEAL_BOTTOM);
    chart.paint(screen, 0, 0);
  }

  for (let i = 0; i < tiles.length; i++) {
    const tile = tiles[i];
    const tileX = i * tileW;
    const canvas = new PixelCanvas(tileW, headerRows);
    canvas.clear(BG);
    const number = tile.text();
    let scale = 2;
    if (textWidth(number, 2) > tileW - 2) scale = 1;
    drawText(canvas, 1, 2, number, NUMBER, scale);
    const sparkX = 1 + textWidth(number, scale) + 2;
    if (sparkX < tileW - 3) areaChart(canvas, sparkX, 2, tileW - sparkX - 1, textHeight(scale), tile.samples, 1, tile.colorTop, tile.colorBottom);
    canvas.paint(screen, tileX, 0);
    putText(screen, tileX + 1, 0, tile.label, LABEL, BG);
  }

  if (chartH > 1 && chartW > 1) {
    putText(screen, 1, chartTop, "100", AXIS, BG);
    putText(screen, 1, chartTop + Math.floor(chartH / 2), "50", AXIS, BG);
    putText(screen, 1, chartTop + chartH - 1, "0", AXIS, BG);
  }
};

const tick = (): void => {
  for (let i = 0; i < tiles.length; i++) tiles[i].tick(rng);
  teal = Math.max(8, Math.min(70, teal + (rng.next() - 0.5) * 8));
  extra = Math.max(8, Math.min(60, extra + (rng.next() - 0.5) * 7));
  tealValues.push(teal);
  combinedValues.push(Math.min(100, teal + extra));
  if (tealValues.length > 400) tealValues.shift();
  if (combinedValues.length > 400) combinedValues.shift();
};

const frame = (): void => {
  if (!running) return;
  draw();
  const out = diffScreens(front, screen);
  if (out.length > 0) term.write(out);
  tick();
  setTimeout(frame, 100);
};

const quit = (): void => {
  if (!running) return;
  running = false;
  term.leave();
  process.exit(0);
};

term.onInput((chunk: Uint8Array) => {
  for (let i = 0; i < chunk.length; i++) if (chunk[i] === 3) quit();
});
term.onResize(() => {
  if (term.isTTY) term.readSize();
});
term.enter();
frame();
