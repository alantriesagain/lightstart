/**
 * @file A dashboard on light's terminal: four tiles with a label, a number in
 * the pixel font at scale 1 and a sparkline, a stacked area chart with a
 * glowing live point, a 7 x 24 heatmap with its legend, a live request strip
 * and two cell bars, drawn through the renderer at 10 frames a second. Run with
 * `node --experimental-strip-types packages/light/native/tui/pixels-demo.ts`,
 * or build it with scriptc like the other native programs. Ctrl+C quits.
 */
import { Renderer, TRoot, Terminal, View, frames, html, mount, signal } from "./index.ts";
import "./dashboard.ts";
import { PixelCanvas, areaChart, barText, drawText, glow, heatLegend, heatmap, rgb, stackedArea, strip, textWidth } from "./pixels.ts";

const BG = rgb(16, 19, 27);
const LABEL = "#94a3b8";
const NUMBER = rgb(241, 245, 249);
const HEAT_DARK = rgb(23, 37, 84);
const HEAT_BRIGHT = rgb(96, 165, 250);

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
const totalValues: number[] = [];
const heatValues: number[] = [];
const marks: number[][] = [];
let teal = 34;
let extra = 24;
for (let i = 0; i < 200; i++) {
  teal = Math.max(8, Math.min(70, teal + (rng.next() - 0.5) * 8));
  extra = Math.max(8, Math.min(60, extra + (rng.next() - 0.5) * 7));
  tealValues.push(teal);
  totalValues.push(Math.min(100, teal + extra));
}
for (let i = 0; i < 7 * 24; i++) heatValues.push(Math.floor(rng.next() * 100));

const tickData = (): void => {
  for (let i = 0; i < tiles.length; i++) tiles[i].tick(rng);
  teal = Math.max(8, Math.min(70, teal + (rng.next() - 0.5) * 8));
  extra = Math.max(8, Math.min(60, extra + (rng.next() - 0.5) * 7));
  tealValues.push(teal);
  totalValues.push(Math.min(100, teal + extra));
  if (tealValues.length > 400) tealValues.shift();
  if (totalValues.length > 400) totalValues.shift();
  for (let i = 0; i < marks.length; i++) marks[i][3] += 1;
  for (let i = marks.length - 1; i >= 0; i--) if (marks[i][3] > 24) marks.splice(i, 1);
  for (let i = 0; i < 3; i++) marks.push([Math.floor(rng.next() * 32), Math.floor(rng.next() * 5), Math.floor(rng.next() * 5), 0]);
  heatValues.shift();
  heatValues.push(Math.floor(rng.next() * 100));
};

const padBar = (fraction: number, cells: number): string => {
  let text = barText(fraction, cells);
  let used = 0;
  for (let i = 0; i < fraction && used < cells; i++) used++;
  if (fraction > used && used < cells) used++;
  while (used < cells) {
    text += " ";
    used++;
  }
  return text;
};

class Dashboard extends View {
  frame = signal(0);

  constructor() {
    super();
    this.box.flex = 1;
  }

  drawTile(canvas: PixelCanvas, index: number): void {
    const tile = tiles[index];
    const number = tile.text();
    drawText(canvas, 0, 0, number, NUMBER, 1);
    const sparkX = textWidth(number, 1) + 2;
    if (sparkX < canvas.width - 2) areaChart(canvas, sparkX, 0, canvas.width - sparkX - 1, canvas.height, tile.samples, 1, tile.colorTop, tile.colorBottom);
  }

  drawChart(canvas: PixelCanvas): void {
    if (canvas.width < 4 || canvas.height < 4) return;
    stackedArea(canvas, 0, 0, canvas.width, canvas.height, [tealValues, totalValues], 100, [[TEAL_TOP, TEAL_BOTTOM], [BLUE_TOP, BLUE_BOTTOM]]);
    const total = totalValues[totalValues.length - 1];
    const top = canvas.height - 1 - Math.round((total / 100) * (canvas.height - 1));
    glow(canvas, canvas.width - 2, top, 3, BLUE_TOP);
  }

  drawHeat(canvas: PixelCanvas): void {
    if (canvas.width < 8 || canvas.height < 8) return;
    const legendH = 2;
    heatmap(canvas, 0, 0, canvas.width, canvas.height - legendH - 1, heatValues, 24, 7, 100, HEAT_DARK, HEAT_BRIGHT, 1);
    heatLegend(canvas, 0, canvas.height - legendH, canvas.width, legendH, HEAT_DARK, HEAT_BRIGHT, 1);
  }

  drawStrip(canvas: PixelCanvas): void {
    strip(canvas, 0, 0, canvas.width, canvas.height, marks);
  }

  render(): unknown {
    const frame = this.frame.value;
    const label = "Live requests " + String(frame % 1000);
    return html`<div flex=1 direction="column" padding=1 gap=1>
      <div direction="row" height=5 gap=1>
        ${tiles.map((tile, i) => html`<div flex=1 direction="column">
          <p fg=${LABEL}>${tile.label}</p>
          <pixel-canvas flex=1 .draw=${(canvas: PixelCanvas) => this.drawTile(canvas, i)} .background=${BG}></pixel-canvas>
        </div>`)}
      </div>
      <pixel-canvas flex=1 .draw=${(canvas: PixelCanvas) => this.drawChart(canvas)} .background=${BG}></pixel-canvas>
      <div direction="row" height=8 gap=1>
        <pixel-canvas flex=1 .draw=${(canvas: PixelCanvas) => this.drawHeat(canvas)} .background=${BG}></pixel-canvas>
        <div width=30 direction="column" gap=1>
          <p fg=${LABEL}>${label}</p>
          <pixel-canvas height=3 .draw=${(canvas: PixelCanvas) => this.drawStrip(canvas)} .background=${BG}></pixel-canvas>
          <text fg="#2dd4bf" bg="#115e59">${padBar(tiles[1].normalized() * 20, 20)}</text>
          <text fg="#fbbf24" bg="#78350f">${padBar(tiles[2].normalized() * 20, 20)}</text>
        </div>
      </div>
    </div>`;
  }
}

const term = new Terminal();
if (!term.isTTY) {
  console.error("pixels-demo: needs an interactive terminal");
  process.exit(2);
}
const root = new TRoot();
const renderer = new Renderer(term, root);
const dashboard = new Dashboard();
mount(dashboard, root);
renderer.onKey = (e) => {
  if (e.ctrl && e.key === "char" && e.text === "c") {
    renderer.stop();
    process.exit(0);
  }
  return false;
};
renderer.start();
setInterval(() => {
  tickData();
  dashboard.frame.value++;
  frames.request();
}, 100);
