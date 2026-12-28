/**
 * @file The `<img>` element on the terminal host: a 2x4 pixel image painted
 * cell by cell as half blocks, clipping inside a scrolled box, alt text while
 * loading, on failure and without a loader, the aspect ratio from width
 * alone with layout rerun when the size arrives, a changed src and removal,
 * clicks, and color depth below truecolor going through the color code.
 */
import { ATTR_DIM, Caret, Clip, DEFAULT_STYLE, MouseEvent, Renderer, Screen, TRoot, childNodes, diffScreens, frames, html, isKnownProp, isKnownTag, layout, paint, render, setColorDepth, signal } from "./index.ts";
import { TImage, ImageState, setImageLoader } from "./image.ts";
import { rgb } from "./pixels.ts";
import { FakeImageLoader } from "./test-image.ts";
import { TestTerminal } from "./test-terminal.ts";
import { done, eq, eqn, ok } from "../assert.ts";

const second = (container) => childNodes(container)[1];

const paintScreen = (root, w, h) => {
  layout(root, w, h, DEFAULT_STYLE);
  const screen = new Screen(w, h);
  paint(root, screen, new Clip(0, 0, w, h), DEFAULT_STYLE, new Caret(), null);
  return screen;
};

const findImage = (node) => {
  if (node instanceof TImage) return node;
  if (node && node.firstChild !== undefined)
    for (let c = node.firstChild; c !== null; c = c.next) {
      const found = findImage(c);
      if (found !== null) return found;
    }
  return null;
};

const paintPixels = () => {
  const pixels = new Int32Array(8);
  pixels[0] = rgb(255, 0, 0);
  pixels[1] = rgb(255, 255, 255);
  pixels[2] = rgb(0, 0, 255);
  pixels[3] = rgb(0, 0, 0);
  pixels[4] = rgb(0, 255, 0);
  pixels[5] = rgb(0, 255, 255);
  pixels[6] = rgb(255, 255, 0);
  pixels[7] = rgb(255, 0, 255);
  return pixels;
};

{
  ok("img is a known tag", isKnownTag("img"));
  ok("src, alt, width and height are known img props", isKnownProp("img", "src") && isKnownProp("img", "alt") && isKnownProp("img", "width") && isKnownProp("img", "height"));
}

{
  const loader = new FakeImageLoader();
  setImageLoader(loader);
  const root = new TRoot();
  render(html`<box><img src="paint.png" width=2 height=2 alt="pic"></img></box>`, root);
  const box = second(root);
  const img = findImage(box);
  ok("the tag makes a TImage box", img !== null && img.tag === "img");
  paintScreen(root, 10, 5);
  eq("the request covers the two by two box", loader.lastRequest("paint.png"), "paint.png|2|2");
  loader.deliver("paint.png", ImageState.ready(2, 4, 2, 4, paintPixels()));
  const screen = paintScreen(root, 10, 5);
  eq("the first row is half blocks", screen.rowText(0, 0, 2), "▀▀");
  eq("the second row is half blocks", screen.rowText(1, 0, 2), "▀▀");
  eq("cell 0,0 top is red", String(screen.styleAt(0).fg), String(rgb(255, 0, 0)));
  eq("cell 0,0 bottom is blue", String(screen.styleAt(0).bg), String(rgb(0, 0, 255)));
  eq("cell 1,0 top is white", String(screen.styleAt(1).fg), String(rgb(255, 255, 255)));
  eq("cell 1,0 bottom is black", String(screen.styleAt(1).bg), String(rgb(0, 0, 0)));
  const atRow1 = screen.w;
  eq("cell 0,1 top is green", String(screen.styleAt(atRow1).fg), String(rgb(0, 255, 0)));
  eq("cell 0,1 bottom is yellow", String(screen.styleAt(atRow1).bg), String(rgb(255, 255, 0)));
  eq("cell 1,1 top is cyan", String(screen.styleAt(atRow1 + 1).fg), String(rgb(0, 255, 255)));
  eq("cell 1,1 bottom is magenta", String(screen.styleAt(atRow1 + 1).bg), String(rgb(255, 0, 255)));
  render(null, root);
}

{
  const loader = new FakeImageLoader();
  setImageLoader(loader);
  const root = new TRoot();
  render(html`<box><img src="aspect.png" width=2 alt="tall"></img><text>below</text></box>`, root);
  const box = second(root);
  const img = findImage(box);
  let screen = paintScreen(root, 10, 6);
  eq("width alone asks for that width and room below", loader.lastRequest("aspect.png"), "aspect.png|2|4096");
  eq("while loading the box is one row", img === null ? "" : String(img.h), "1");
  eq("the next element sits under the loading box", screen.rowText(1, 0, 5), "below");
  loader.deliver("aspect.png", ImageState.ready(2, 6, 2, 6, new Int32Array(12)));
  screen = paintScreen(root, 10, 6);
  eq("width alone keeps the aspect ratio in rows", img === null ? "" : String(img.w) + "x" + String(img.h), "2x3");
  eq("and layout runs again when the size is known", screen.rowText(3, 0, 5), "below");
  render(null, root);
}

{
  const loader = new FakeImageLoader();
  setImageLoader(loader);
  const root = new TRoot();
  render(html`<box><img src="a.png" alt="cat"></img></box>`, root);
  let screen = paintScreen(root, 20, 3);
  eq("alt text while loading", screen.rowText(0, 0, 12), "[image: cat]");
  ok("alt text is dim", screen.styleAt(0).has(ATTR_DIM));
  loader.deliver("a.png", ImageState.failed("not found"));
  screen = paintScreen(root, 20, 3);
  eq("alt text on failure", screen.rowText(0, 0, 12), "[image: cat]");
  ok("alt text on failure is dim", screen.styleAt(0).has(ATTR_DIM));
  setImageLoader(null);
  render(html`<box><img src="b.png" alt="none"></img></box>`, root);
  screen = paintScreen(root, 20, 3);
  eq("alt text without a loader", screen.rowText(0, 0, 13), "[image: none]");
  ok("alt text without a loader is dim", screen.styleAt(0).has(ATTR_DIM));
  render(null, root);
}

{
  const loader = new FakeImageLoader();
  setImageLoader(loader);
  const root = new TRoot();
  render(html`<box height=1 scroll scrollTop=1><img src="paint.png" width=2 height=2 alt="p"></img></box>`, root);
  paintScreen(root, 10, 3);
  loader.deliver("paint.png", ImageState.ready(2, 4, 2, 4, paintPixels()));
  const screen = paintScreen(root, 10, 3);
  eq("the scrolled image shows its second cell row", screen.rowText(0, 0, 2), "▀▀");
  eq("cell 0,0 is the scrolled row's top", String(screen.styleAt(0).fg), String(rgb(0, 255, 0)));
  eq("cell 0,0 is the scrolled row's bottom", String(screen.styleAt(0).bg), String(rgb(255, 255, 0)));
  eq("cell 1,0 is the scrolled row's top", String(screen.styleAt(1).fg), String(rgb(0, 255, 255)));
  eq("cell 1,0 is the scrolled row's bottom", String(screen.styleAt(1).bg), String(rgb(255, 0, 255)));
  render(null, root);
}

{
  const loader = new FakeImageLoader();
  setImageLoader(loader);
  const root = new TRoot();
  const source = signal("one.png");
  const view = () => html`<box><img src=${source.value} alt="a"></img></box>`;
  render(view(), root);
  paintScreen(root, 10, 3);
  ok("the first source is requested", loader.listening("one.png"));
  source.value = "two.png";
  render(view(), root);
  paintScreen(root, 10, 3);
  ok("a changed src requests the new source", loader.listening("two.png"));
  ok("and stops listening to the old one", !loader.listening("one.png"));
  ok("the old request was cancelled", loader.cancelled.some((key) => key.startsWith("one.png|")));
  render(null, root);
  ok("leaving the tree stops listening", !loader.listening("two.png"));
}

{
  const loader = new FakeImageLoader();
  setImageLoader(loader);
  const root = new TRoot();
  render(html`<box><img src="paint.png" width=2 height=2 alt="c"></img></box>`, root);
  paintScreen(root, 10, 5);
  loader.deliver("paint.png", ImageState.ready(2, 4, 2, 4, paintPixels()));
  const screen = paintScreen(root, 10, 5);
  setColorDepth("truecolor");
  const trueOut = diffScreens(new Screen(10, 5), screen);
  ok("truecolor sends 24-bit color", trueOut.includes("38;2;") && trueOut.includes("48;2;"));
  setColorDepth("256");
  const out256 = diffScreens(new Screen(10, 5), screen);
  ok("256 colors send palette indices", out256.includes("38;5;") && out256.includes("48;5;") && !out256.includes("38;2;"));
  setColorDepth("16");
  const out16 = diffScreens(new Screen(10, 5), screen);
  ok("16 colors send ANSI colors", out16.length > 0 && !out16.includes("38;") && !out16.includes("48;") && out16.includes("91") && out16.includes("104"));
  setColorDepth("truecolor");
  render(null, root);
}

{
  const loader = new FakeImageLoader();
  setImageLoader(loader);
  const root = new TRoot();
  let clicks = 0;
  render(html`<box><img src="click.png" width=2 height=2 alt="c" @click=${() => {
    clicks++;
  }}></img></box>`, root);
  frames.flush();
  const renderer = new Renderer(new TestTerminal(), root);
  renderer.start();
  renderer.renderFrame();
  renderer.dispatchMouse(new MouseEvent("mousedown", 0, 0, 0, false, false, false));
  renderer.dispatchMouse(new MouseEvent("mouseup", 0, 0, 0, false, false, false));
  eqn("a click on the img reaches its handler", clicks, 1);
  renderer.stop();
  render(null, root);
}

setImageLoader(null);
done();
