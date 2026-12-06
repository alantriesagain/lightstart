/**
 * @lightstart/light/native/tui/pixels: a pixel canvas drawn with half blocks.
 * Each cell shows two stacked pixels as `▀`, its foreground the top pixel and
 * its background the bottom pixel, so a canvas of `cols` by `rows` cells is
 * `cols` by `rows * 2` pixels. Colors are packed the way `#rrggbb` is in
 * `color.ts`. The canvas draws a small bold pixel font, an area chart and a
 * sparkline, for terminal dashboards.
 */
import { Screen } from "./screen.ts";
import { COLOR_DEFAULT, Style, TRUECOLOR_FLAG } from "./style.ts";

const DEFAULT_PIXEL = TRUECOLOR_FLAG | 0x000000;

const clampByte = (v: number): number => (v < 0 ? 0 : v > 255 ? 255 : Math.round(v));

const component = (c: number, shift: number): number => {
  if ((c & TRUECOLOR_FLAG) !== 0) return (c >> shift) & 255;
  const rgb = c & 0xffffff;
  return (rgb >> shift) & 255;
};

/** A truecolor packed the way `color.ts` packs a `#rrggbb`, with each channel clamped to 0..255. */
export const rgb = (r: number, g: number, b: number): number => TRUECOLOR_FLAG | (clampByte(r) << 16) | (clampByte(g) << 8) | clampByte(b);

/** The color `t` of the way from `a` (0) to `b` (1), channel by channel. */
export const mix = (a: number, b: number, t: number): number => {
  const f = t < 0 ? 0 : t > 1 ? 1 : t;
  return rgb(
    component(a, 16) + (component(b, 16) - component(a, 16)) * f,
    component(a, 8) + (component(b, 8) - component(a, 8)) * f,
    component(a, 0) + (component(b, 0) - component(a, 0)) * f,
  );
};

const brighten = (c: number, t: number): number => mix(c, rgb(255, 255, 255), t);

const FONT_INDEX = "0123456789,.-+%: ";
const FONT: string[][] = [
  [".###.", "##.##", "##.##", "##.##", "##.##", "##.##", ".###."],
  ["..#..", ".##..", "..#..", "..#..", "..#..", "..#..", ".###."],
  [".###.", "##.##", "....#", "...#.", "..#..", ".#...", "#####"],
  ["#####", "...#.", "..##.", "...#.", "....#", "##.##", ".###."],
  ["...#.", "..##.", ".#.#.", "#..#.", "#####", "...#.", "...#."],
  ["#####", "#....", "####.", "....#", "....#", "##.##", ".###."],
  ["..##.", ".#...", "#....", "####.", "##.##", "##.##", ".###."],
  ["#####", "....#", "...#.", "..#..", ".#...", ".#...", ".#..."],
  [".###.", "##.##", "##.##", ".###.", "##.##", "##.##", ".###."],
  [".###.", "##.##", "##.##", ".####", "....#", "...#.", ".##.."],
  [".....", ".....", ".....", ".....", "..##.", "..##.", ".#..."],
  [".....", ".....", ".....", ".....", ".....", ".##..", ".##.."],
  [".....", ".....", ".....", "#####", ".....", ".....", "....."],
  [".....", "..#..", "..#..", "#####", "..#..", "..#..", "....."],
  ["##..#", "##.#.", "...#.", "..#..", ".#...", "#.##.", "#..##"],
  [".....", ".##..", ".##..", ".....", ".##..", ".##..", "....."],
  [".....", ".....", ".....", ".....", ".....", ".....", "....."],
];

const FONT_WIDTH = 5;
const FONT_HEIGHT = 7;

const glyphOf = (ch: string): string[] => {
  const at = FONT_INDEX.indexOf(ch);
  return FONT[at >= 0 ? at : FONT.length - 1];
};

/** How many cells wide `text` draws in the pixel font at `scale`. */
export const textWidth = (text: string, scale: number): number => {
  const s = scale < 1 ? 1 : Math.round(scale);
  return text.length * (FONT_WIDTH + 1) * s;
};

/** The number of pixel rows `text` draws at `scale`. */
export const textHeight = (scale: number): number => FONT_HEIGHT * (scale < 1 ? 1 : Math.round(scale));

export class PixelCanvas {
  cols: number;
  rows: number;
  width: number;
  height: number;
  pixels: Int32Array;

  constructor(cols: number, rows: number) {
    this.cols = cols > 0 ? cols : 0;
    this.rows = rows > 0 ? rows : 0;
    this.width = this.cols;
    this.height = this.rows * 2;
    this.pixels = new Int32Array(this.width * this.height);
    this.clear(DEFAULT_PIXEL);
  }

  clear(rgb: number): void {
    this.pixels.fill(rgb);
  }

  inside(x: number, y: number): boolean {
    return x >= 0 && y >= 0 && x < this.width && y < this.height;
  }

  set(x: number, y: number, rgb: number): void {
    if (!this.inside(x, y)) return;
    this.pixels[y * this.width + x] = rgb;
  }

  get(x: number, y: number): number {
    if (!this.inside(x, y)) return DEFAULT_PIXEL;
    return this.pixels[y * this.width + x];
  }

  blend(x: number, y: number, rgb: number, alpha: number): void {
    if (!this.inside(x, y)) return;
    const a = alpha < 0 ? 0 : alpha > 1 ? 1 : alpha;
    if (a <= 0) return;
    if (a >= 1) {
      this.set(x, y, rgb);
      return;
    }
    this.set(x, y, mix(this.get(x, y), rgb, a));
  }

  fillRect(x: number, y: number, w: number, h: number, rgb: number): void {
    for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) this.set(xx, yy, rgb);
  }

  paint(screen: Screen, left: number, top: number): void {
    for (let row = 0; row < this.rows; row++) {
      for (let col = 0; col < this.cols; col++) {
        const upper = this.get(col, row * 2);
        const lower = this.get(col, row * 2 + 1);
        if (upper === lower) screen.put(left + col, top + row, " ", 1, new Style(COLOR_DEFAULT, lower, 0));
        else screen.put(left + col, top + row, "▀", 1, new Style(upper, lower, 0));
      }
    }
  }
}

/** Draw `text` in the 5x7 pixel font at `x`, `y` (pixels), `scale` 1 or 2, scale 1 when not given. */
export const drawText = (canvas: PixelCanvas, x: number, y: number, text: string, rgb: number, scale: number = 1): void => {
  const s = scale < 1 ? 1 : Math.round(scale);
  const advance = (FONT_WIDTH + 1) * s;
  for (let i = 0; i < text.length; i++) {
    const rows = glyphOf(text.charAt(i));
    const baseX = x + i * advance;
    for (let ry = 0; ry < FONT_HEIGHT; ry++) {
      const line = rows[ry];
      for (let rx = 0; rx < FONT_WIDTH; rx++) {
        if (line.charAt(rx) !== "#") continue;
        canvas.fillRect(baseX + rx * s, y + ry * s, s, s, rgb);
      }
    }
  }
};

/** An area chart of `values` (oldest first) in the `w` by `h` pixel box at `x`, `y`: each column from the bottom to its value scaled to `top`, colored from `rgbBottom` to `rgbTop`, the top edge brighter, the first quarter faded in over the background. */
export const areaChart = (canvas: PixelCanvas, x: number, y: number, w: number, h: number, values: number[], top: number, rgbTop: number, rgbBottom: number): void => {
  if (w <= 0 || h <= 0 || top <= 0) return;
  const count = values.length;
  const fade = Math.floor(w / 4);
  for (let col = 0; col < w; col++) {
    const at = count - w + col;
    if (at < 0 || at >= count) continue;
    let value = values[at];
    if (value < 0) value = 0;
    if (value > top) value = top;
    const height = Math.round((value / top) * h);
    if (height <= 0) continue;
    const alpha = col < fade && fade > 0 ? (col + 1) / fade : 1;
    for (let row = 0; row < height; row++) {
      const py = y + h - 1 - row;
      const t = height <= 1 ? 1 : row / (height - 1);
      let color = mix(rgbBottom, rgbTop, t);
      if (row === height - 1) color = brighten(color, 0.35);
      canvas.blend(x + col, py, color, alpha);
    }
  }
};

/**
 * A stacked area chart: `series` are cumulative boundaries from the bottom up,
 * so column `i` of series `j` fills from the value series `j - 1` for that
 * column to its own, with the `[top, bottom]` gradient of `colors[j]`.
 */
export const stackedArea = (canvas: PixelCanvas, x: number, y: number, w: number, h: number, series: number[][], top: number, colors: number[][]): void => {
  if (w <= 0 || h <= 0 || top <= 0 || series.length === 0 || colors.length === 0) return;
  const count = series[0].length;
  const fade = Math.floor(w / 4);
  for (let col = 0; col < w; col++) {
    const at = count - w + col;
    if (at < 0 || at >= count) continue;
    const alpha = col < fade && fade > 0 ? (col + 1) / fade : 1;
    let base = 0;
    for (let layer = 0; layer < series.length; layer++) {
      const values = series[layer];
      if (at >= values.length) continue;
      let value = values[at];
      if (value < 0) value = 0;
      if (value > top) value = top;
      const height = Math.round((value / top) * h);
      if (height <= base) continue;
      const pair = colors[layer < colors.length ? layer : colors.length - 1];
      const span = height - base;
      for (let row = base; row < height; row++) {
        const py = y + h - 1 - row;
        const t = span <= 1 ? 1 : (row - base) / (span - 1);
        let color = mix(pair[1], pair[0], t);
        if (row === height - 1) color = brighten(color, 0.35);
        canvas.blend(x + col, py, color, alpha);
      }
      base = height;
    }
  }
};

/** The 5-step color of `heatColor` at `t` (0..1) between `dark` and `bright`. */
export const heatColor = (t: number, dark: number, bright: number): number => {
  const f = t < 0 ? 0 : t > 1 ? 1 : t;
  let step = Math.floor(f * 5);
  if (step > 4) step = 4;
  return mix(dark, bright, step / 4);
};

/** A `cols` by `rows` heatmap in the `w` by `h` pixel box at `x`, `y`, each cell a filled block with `gap` pixels between cells, colored in 5 steps by its value over `max`. */
export const heatmap = (canvas: PixelCanvas, x: number, y: number, w: number, h: number, values: number[], cols: number, rows: number, max: number, dark: number, bright: number, gap: number = 1): void => {
  if (w <= 0 || h <= 0 || cols <= 0 || rows <= 0) return;
  const cw = Math.floor((w - gap * (cols - 1)) / cols);
  const ch = Math.floor((h - gap * (rows - 1)) / rows);
  if (cw <= 0 || ch <= 0) return;
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      const at = row * cols + col;
      const value = at < values.length ? values[at] : 0;
      const color = heatColor(max > 0 ? value / max : 0, dark, bright);
      canvas.fillRect(x + col * (cw + gap), y + row * (ch + gap), cw, ch, color);
    }
  }
};

/** The heatmap's legend: the 5 steps from `dark` to `bright` across `w`, each `h` pixels tall, `gap` apart. */
export const heatLegend = (canvas: PixelCanvas, x: number, y: number, w: number, h: number, dark: number, bright: number, gap: number = 1): void => {
  if (w <= 0 || h <= 0) return;
  const steps = 5;
  const cw = Math.floor((w - gap * (steps - 1)) / steps);
  if (cw <= 0) return;
  for (let step = 0; step < steps; step++) canvas.fillRect(x + step * (cw + gap), y, cw, h, heatColor(step / (steps - 1), dark, bright));
};

/** A soft halo of `color` around the pixel at `x`, `y`, fading with distance to `radius`, with a bright one-pixel dot at the center. */
export const glow = (canvas: PixelCanvas, x: number, y: number, radius: number, color: number): void => {
  if (radius < 0) return;
  const r = Math.ceil(radius);
  for (let dy = -r; dy <= r; dy++) {
    for (let dx = -r; dx <= r; dx++) {
      const distance = Math.sqrt(dx * dx + dy * dy);
      if (distance > radius) continue;
      if (distance < 0.5) {
        canvas.set(x, y, brighten(color, 0.45));
        continue;
      }
      const falloff = 1 - distance / radius;
      canvas.blend(x + dx, y + dy, color, falloff * falloff * 0.8);
    }
  }
};

/** The default colors a strip's `colorIndex` chooses from. */
export const STRIP_COLORS: number[] = [rgb(96, 165, 250), rgb(45, 212, 191), rgb(251, 191, 36), rgb(248, 113, 113), rgb(167, 139, 250)];

/** A live strip of short marks in the `w` by `h` pixel box at `x`, `y`: each mark's `[column, row, colorIndex, age]` draws a two-pixel run that fades as its age grows. */
export const strip = (canvas: PixelCanvas, x: number, y: number, w: number, h: number, marks: number[][]): void => {
  for (let i = 0; i < marks.length; i++) {
    const mark = marks[i];
    const col = Math.round(mark[0]);
    const row = Math.round(mark[1]);
    if (col < 0 || col >= w || row < 0 || row >= h) continue;
    const index = ((Math.round(mark[2]) % STRIP_COLORS.length) + STRIP_COLORS.length) % STRIP_COLORS.length;
    const color = STRIP_COLORS[index];
    const age = mark[3] > 0 ? mark[3] : 0;
    const alpha = 1 / (1 + age * 0.6);
    const run = w - col < 2 ? w - col : 2;
    for (let part = 0; part < run; part++) canvas.blend(x + col + part, y + row, color, alpha * (1 - part * 0.25));
  }
};

const BAR_PARTS = ["▏", "▎", "▍", "▌", "▋", "▊", "▉"];

/** A bar of `fraction` cells: full blocks and, when it ends partway through a cell, one of `▏▎▍▌▋▊▉`, so `barText(2.25, 4)` is `██▎`. */
export const barText = (fraction: number, cells: number): string => {
  const total = fraction < 0 ? 0 : fraction;
  let full = Math.floor(total);
  if (full > cells) full = cells;
  let out = "";
  for (let i = 0; i < full; i++) out += "█";
  if (full >= cells) return out;
  const rest = total - full;
  if (rest <= 0.001) return out;
  let part = Math.round(rest * 8) - 1;
  if (part < 0) part = 0;
  if (part > BAR_PARTS.length - 1) part = BAR_PARTS.length - 1;
  return out + BAR_PARTS[part];
};
