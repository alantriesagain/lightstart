/**
 * @file The image store with kitty graphics on: the decoder's pixel box and
 * arguments, the cells a small image takes, the averaged half-block pixels,
 * the graphic in the state, and decoding again after its graphic is freed.
 */
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ImageListener, ImageState } from "@lightstart/light/native/tui/image.ts";
import { TerminalGraphics, setTerminalGraphics } from "@lightstart/light/native/tui/graphics.ts";
import { rgb } from "@lightstart/light/native/tui/pixels.ts";
import { done, eq, eqn, ok } from "@lightstart/test/assert.ts";
import { ImageStore } from "../store.ts";

const fixture = (name: string): string => "test/fixtures/" + name;

const fetchState = (store: ImageStore, path: string, cols: number, rows: number, timeoutMs: number = 4000): Promise<ImageState> =>
  new Promise((resolve) => {
    let settled = false;
    const listener = new ImageListener(() => {
      if (!settled && listener.state.status !== "loading") {
        settled = true;
        resolve(listener.state);
      }
    });
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        resolve(ImageState.failed("test timed out"));
      }
    }, timeoutMs);
    timer.unref();
    store.request(path, cols, rows, listener);
  });

const spawnCount = (marker: string): number => {
  if (!existsSync(marker)) return 0;
  const text = readFileSync(marker, "utf8").trim();
  return text.length === 0 ? 0 : text.split("\n").length;
};

const markerLines = (marker: string): string[] => {
  if (!existsSync(marker)) return [];
  const text = readFileSync(marker, "utf8").trim();
  return text.length === 0 ? [] : text.split("\n");
};

const main = async (): Promise<void> => {
  const dir = mkdtempSync(join(tmpdir(), "tui-image-graphics-"));
  let seq = 0;
  const payloadFile = (width: number, height: number, rgba: Uint8Array): string => {
    seq++;
    const file = join(dir, "payload-" + String(seq) + ".bin");
    const header = String(width) + " " + String(height) + " " + String(width) + " " + String(height) + "\n";
    const bytes = Buffer.alloc(header.length + rgba.length);
    bytes.write(header, 0, "ascii");
    bytes.set(rgba, header.length);
    writeFileSync(file, bytes);
    return file;
  };
  const scriptFor = (payload: string, marker: string): string =>
    "printf '%s %s\\n' \"$1\" \"$2\" >> " + JSON.stringify(marker) + "; cat " + JSON.stringify(payload);
  try {
    const twoByTwo = new Uint8Array(16);
    for (let i = 0; i < 16; i++) twoByTwo[i] = 255;
    const smallPayload = payloadFile(2, 2, twoByTwo);

    {
      setTerminalGraphics(null);
      const marker = join(dir, "off.args");
      const store = new ImageStore({ decoder: ["sh", "-c", scriptFor(smallPayload, marker)], background: rgb(0, 0, 0) });
      const state = await fetchState(store, fixture("paint.png"), 2, 2);
      eq("with graphics off the decode is ready", state.status, "ready");
      eq("the decoder gets the half-block pixel box", markerLines(marker).join(","), "2 4");
      eq("with graphics off the state has no graphic", String(state.graphic === null), "true");
      eqn("with graphics off the state keeps the pixel width", state.width, 2);
      eqn("with graphics off the state keeps the pixel height", state.height, 2);
    }

    {
      const writes: string[] = [];
      const g = new TerminalGraphics((s) => writes.push(s));
      setTerminalGraphics(g);
      g.reportQuery(true);
      g.reportCellSize(9, 18);
      const marker = join(dir, "on.args");
      const store = new ImageStore({ decoder: ["sh", "-c", scriptFor(smallPayload, marker)], background: rgb(0, 0, 0) });
      const state = await fetchState(store, fixture("paint.png"), 2, 2);
      eq("with graphics on the decode is ready", state.status, "ready");
      eq("the decoder gets the box in real pixels", markerLines(marker).join(","), "18 36");
      ok("the state carries a ready graphic", state.graphic !== null && state.graphic.ready);
      eq("a small 2x2 image at cell 9x18 takes one cell column and one cell row", String(state.width) + "x" + String(state.height) + " graphic=" + String(state.graphic === null ? "" : String(state.graphic.cols) + "x" + String(state.graphic.rows)), "1x2 graphic=1x1");
      ok("the graphic was sent with a virtual placement", writes.some((w) => w.includes("a=T,U=1") && w.includes("c=1,r=1")));

      const oldGraphic = state.graphic;
      if (oldGraphic !== null) g.free(oldGraphic);
      eq("free marks the state's graphic not ready", String(oldGraphic === null ? false : oldGraphic.ready), "false");
      eqn("the decode ran once so far", spawnCount(marker), 1);
      const again = await fetchState(store, fixture("paint.png"), 2, 2);
      eq("after a free the next request decodes again", again.status, "ready");
      eqn("a second decode ran", spawnCount(marker), 2);
      ok("the new state has a new ready graphic", again.graphic !== null && again.graphic.ready && again.graphic !== oldGraphic);
    }

    {
      const g = new TerminalGraphics(() => {});
      setTerminalGraphics(g);
      g.reportQuery(true);
      g.reportCellSize(2, 4);
      const rgba = new Uint8Array(4 * 4 * 4);
      let at = 0;
      for (let y = 0; y < 4; y++) {
        for (let x = 0; x < 4; x++) {
          let r = 0;
          let gg = 0;
          let b = 0;
          if (y < 2 && x < 2) r = x === 1 && y === 1 ? 200 : 0;
          else if (y < 2 && x >= 2) gg = x === 3 && y === 1 ? 200 : 0;
          else if (y >= 2 && x < 2) b = x === 1 && y === 3 ? 200 : 0;
          else {
            const v = x === 3 && y === 3 ? 200 : 0;
            r = v;
            gg = v;
            b = v;
          }
          rgba[at] = r;
          rgba[at + 1] = gg;
          rgba[at + 2] = b;
          rgba[at + 3] = 255;
          at += 4;
        }
      }
      const payload = payloadFile(4, 4, rgba);
      const marker = join(dir, "avg.args");
      const store = new ImageStore({ decoder: ["sh", "-c", scriptFor(payload, marker)], background: rgb(0, 0, 0) });
      const state = await fetchState(store, fixture("paint.png"), 2, 1);
      eq("the 4x4 image at cell 2x4 decodes in a 4x4 box", markerLines(marker).join(","), "4 4");
      eq("the image takes two columns and one row", String(state.width) + "x" + String(state.height), "2x2");
      ok("the half-block pixels are averaged over each area", state.pixels !== null && state.pixels.length === 4 && state.pixels[0] === rgb(50, 0, 0) && state.pixels[1] === rgb(0, 50, 0) && state.pixels[2] === rgb(0, 0, 50) && state.pixels[3] === rgb(50, 50, 50));
      ok("the state has its graphic", state.graphic !== null && state.graphic.ready && state.graphic.cols === 2 && state.graphic.rows === 1);
    }
  } finally {
    setTerminalGraphics(null);
    rmSync(dir, { recursive: true, force: true });
  }
  done();
};

await main();
