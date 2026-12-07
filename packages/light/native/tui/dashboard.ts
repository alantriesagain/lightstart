/**
 * @lightstart/light/native/tui/dashboard: a `pixel-canvas` element for light
 * views. It sizes a `PixelCanvas` to its laid-out box, calls its draw callback
 * on every paint, and writes the canvas into the frame, so the renderer's diff
 * sends only the cells that changed.
 */
import { PixelCanvas, rgb } from "./pixels.ts";
import type { Clip } from "./paint.ts";
import { frames } from "./scheduler.ts";
import { COLOR_DEFAULT, Style } from "./style.ts";
import type { Screen } from "./screen.ts";
import { View, define } from "./view.ts";

const BLACK = rgb(0, 0, 0);

const noop = (_canvas: PixelCanvas): void => {};

/** A view whose box is a pixel canvas; `<pixel-canvas .draw=${fn} .background=${color}>` draws it. */
export class PixelCanvasElement extends View {
  draw = this.prop<(canvas: PixelCanvas) => void>("draw", noop);
  background = this.prop<number>("background", BLACK);
  canvas: PixelCanvas;

  constructor() {
    super();
    this.canvas = new PixelCanvas(0, 0);
    this.box.paintSelf = (screen: Screen, clip: Clip, x: number, y: number, w: number, h: number): void => {
      this.paintInto(screen, clip, x, y, w, h);
    };
  }

  /** Ask for a frame, which paints and so draws the canvas again. */
  redraw(): void {
    frames.request();
  }

  paintInto(screen: Screen, clip: Clip, x: number, y: number, w: number, h: number): void {
    if (w <= 0 || h <= 0) return;
    if (this.canvas.cols !== w || this.canvas.rows !== h) this.canvas = new PixelCanvas(w, h);
    this.canvas.clear(this.background.value);
    this.draw.value(this.canvas);
    for (let row = 0; row < this.canvas.rows; row++) {
      for (let col = 0; col < this.canvas.cols; col++) {
        if (!clip.contains(x + col, y + row)) continue;
        const upper = this.canvas.get(col, row * 2);
        const lower = this.canvas.get(col, row * 2 + 1);
        if (upper === lower) {
          if (upper === this.background.value) screen.put(x + col, y + row, " ", 1, new Style(COLOR_DEFAULT, lower, 0));
          else screen.put(x + col, y + row, "█", 1, new Style(upper, lower, 0));
        } else screen.put(x + col, y + row, "▀", 1, new Style(upper, lower, 0));
      }
    }
  }
}

define("pixel-canvas", PixelCanvasElement);
