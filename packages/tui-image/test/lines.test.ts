// @file A small PNG decoded by the store, drawn as image rows of light lines cell by cell.
import { Caret, Clip, DEFAULT_STYLE, Line, LineImage, LineSource, LineView, Screen, TRoot, View, frames, html, layout, mount, paint } from "@lightstart/light/native/tui";
import { rgb } from "@lightstart/light/native/tui/pixels.ts";
import { ImageListener, ImageState } from "@lightstart/light/native/tui/image.ts";
import { done, eq } from "@lightstart/test/assert.ts";
import { ImageStore, TuiImageLoader } from "../store.ts";

class ImageLines extends LineSource {
  rows: Line[] = [];

  count(): number {
    return this.rows.length;
  }

  line(index: number, _width: number): Line {
    return index >= 0 && index < this.rows.length ? this.rows[index] : new Line();
  }
}

class Box extends View {
  readonly view = new LineView();

  constructor() {
    super();
    this.box.flex = 1;
  }

  override render(): unknown {
    return html`<div flex=1>${this.view}</div>`;
  }
}

const fetch = (store: ImageStore, path: string, cols: number, rows: number): Promise<ImageState> =>
  new Promise((resolve) => {
    const listener = new ImageListener(() => {
      if (listener.state.status !== "loading") resolve(listener.state);
    });
    store.request(path, cols, rows, listener);
  });

const main = async (): Promise<void> => {
  const store = new ImageStore({ decoder: ["native/out/image-host"], background: rgb(0, 0, 0) });
  const loader = new TuiImageLoader(store);
  eq("the store has an image loader", String(loader.store === store), "true");
  const state = await fetch(store, "test/fixtures/paint.png", 2, 4);
  eq("the small PNG decodes", state.status, "ready");
  const pixels = state.pixels === null ? new Int32Array(8) : state.pixels;
  const source = new ImageLines();
  for (let r = 0; r < 2; r++) {
    const l = new Line();
    l.add("  ", "gray");
    l.decor = 1;
    l.image = new LineImage(pixels, state.width, state.height, r, "paint.png", "", 2);
    source.rows.push(l);
  }
  const holder = new Box();
  holder.view.fit = true;
  holder.view.setSource(source);
  const root = new TRoot();
  mount(holder, root);
  for (let i = 0; i < 3; i++) {
    frames.flush();
    layout(root, 8, 3, DEFAULT_STYLE);
  }
  const screen = new Screen(8, 3);
  paint(root, screen, new Clip(0, 0, 8, 3), DEFAULT_STYLE, new Caret(), null);
  eq("the PNG's rows are half blocks", screen.rowText(0, 0, 4) + "|" + screen.rowText(1, 0, 4), "  ▀▀|  ▀▀");
  eq("the first cell draws its top and bottom pixels", String(screen.styleAt(2).fg) + "|" + String(screen.styleAt(2).bg), String(rgb(255, 0, 0)) + "|" + String(rgb(0, 0, 255)));
  eq("the second cell row draws the lower pixels", String(screen.styleAt(screen.w + 2).fg) + "|" + String(screen.styleAt(screen.w + 2).bg), String(rgb(0, 255, 0)) + "|" + String(rgb(255, 255, 0)));
  done();
};

await main();
