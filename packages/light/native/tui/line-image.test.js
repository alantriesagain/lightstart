/**
 * @file Image rows on lines: half-block painting cell by cell, clipping when half scrolled out,
 * copy leaving every image cell and row out, and a run or image row carrying its image target and
 * link href.
 */
import { Caret, Clip, DEFAULT_STYLE, Line, LineImage, Screen, TRoot, TRUECOLOR_FLAG, TerminalGraphics, copyRows, diffScreens, frames, hrefAt, layout, mount, paint, placeholder, setTerminalGraphics, targetAt } from "./index.ts";
import { rgb } from "./pixels.ts";
import { Holder, Rows } from "./test-lines.ts";
import { done, eq, ok } from "../assert.ts";

const pixels = new Int32Array(8);
pixels[0] = rgb(255, 0, 0);
pixels[1] = rgb(255, 255, 255);
pixels[2] = rgb(0, 0, 255);
pixels[3] = rgb(0, 0, 0);
pixels[4] = rgb(0, 255, 0);
pixels[5] = rgb(0, 255, 255);
pixels[6] = rgb(255, 255, 0);
pixels[7] = rgb(255, 0, 255);

const imageLine = (row) => {
  const l = new Line();
  l.add("  ", "gray");
  l.decor = 1;
  l.image = new LineImage(pixels, 2, 4, row, "a.png", "https://example.com/a");
  return l;
};

{
  const l = imageLine(0);
  eq("an image row carries its target and link under its cells", targetAt(l, 2) + "|" + targetAt(l, 3) + "|" + hrefAt(l, 2), "a.png|a.png|https://example.com/a");
  eq("its indent carries neither", targetAt(l, 0) + "|" + hrefAt(l, 0), "|");
  const p = new Line();
  const r = p.add("[image: alt]", "gray");
  r.target = "b.png";
  r.href = "https://example.com/b";
  eq("a placeholder run carries its target beside its href", targetAt(p, 2) + "|" + hrefAt(p, 2), "b.png|https://example.com/b");
}

{
  const rows = new Rows();
  const top = new Line();
  top.add("top", "");
  rows.lines.push(top, imageLine(0), imageLine(1));
  const bottom = new Line();
  bottom.add("bottom", "");
  rows.lines.push(bottom);
  const holder = new Holder();
  const root = new TRoot();
  holder.view.fit = true;
  holder.view.setSource(rows);
  mount(holder, root);
  for (let i = 0; i < 3; i++) {
    frames.flush();
    layout(root, 12, 5, DEFAULT_STYLE);
  }
  const screen = new Screen(12, 5);
  paint(root, screen, new Clip(0, 0, 12, 5), DEFAULT_STYLE, new Caret(), null);
  eq("the first row is text", screen.rowText(0, 0, 3), "top");
  eq("the image rows draw half blocks after their indent", screen.rowText(1, 0, 4) + "|" + screen.rowText(2, 0, 4), "  ▀▀|  ▀▀");
  const row1 = screen.w;
  eq("cell 2,1 top is red", String(screen.styleAt(row1 + 2).fg), String(rgb(255, 0, 0)));
  eq("cell 2,1 bottom is blue", String(screen.styleAt(row1 + 2).bg), String(rgb(0, 0, 255)));
  eq("cell 3,1 top is white", String(screen.styleAt(row1 + 3).fg), String(rgb(255, 255, 255)));
  eq("cell 3,1 bottom is black", String(screen.styleAt(row1 + 3).bg), String(rgb(0, 0, 0)));
  const row2 = screen.w * 2;
  eq("cell 2,2 top is green", String(screen.styleAt(row2 + 2).fg), String(rgb(0, 255, 0)));
  eq("cell 2,2 bottom is yellow", String(screen.styleAt(row2 + 2).bg), String(rgb(255, 255, 0)));
  eq("cell 3,2 top is cyan", String(screen.styleAt(row2 + 3).fg), String(rgb(0, 255, 255)));
  eq("cell 3,2 bottom is magenta", String(screen.styleAt(row2 + 3).bg), String(rgb(255, 0, 255)));
}

{
  const rows = new Rows();
  const top = new Line();
  top.add("top", "");
  rows.lines.push(top, imageLine(0), imageLine(1));
  const bottom = new Line();
  bottom.add("bottom", "");
  rows.lines.push(bottom);
  const holder = new Holder();
  const root = new TRoot();
  holder.view.setSource(rows);
  mount(holder, root);
  for (let i = 0; i < 3; i++) {
    frames.flush();
    layout(root, 12, 2, DEFAULT_STYLE);
  }
  holder.view.scrollTo(2);
  for (let i = 0; i < 3; i++) {
    frames.flush();
    layout(root, 12, 2, DEFAULT_STYLE);
  }
  const screen = new Screen(12, 2);
  paint(root, screen, new Clip(0, 0, 12, 2), DEFAULT_STYLE, new Caret(), null);
  eq("half scrolled out, the visible image row is the second cell row", screen.rowText(0, 0, 4), "  ▀▀");
  eq("its top pixel is green", String(screen.styleAt(2).fg), String(rgb(0, 255, 0)));
  eq("its bottom pixel is yellow", String(screen.styleAt(2).bg), String(rgb(255, 255, 0)));
}

{
  const rows = new Rows();
  const top = new Line();
  top.add("top", "");
  rows.lines.push(top, imageLine(0), imageLine(1));
  const bottom = new Line();
  bottom.add("bottom", "");
  rows.lines.push(bottom);
  eq("a copy skips image rows and never copies image cells", copyRows(rows, 0, 0, rows.count() - 1, -1, 12), "top\nbottom");
  eq("a selection over the image rows alone copies nothing", copyRows(rows, 1, 2, 2, 3, 12), "");
}
{
  const g = new TerminalGraphics(() => {});
  setTerminalGraphics(g);
  g.reportQuery(true);
  g.reportCellSize(9, 18);
  const graphic = g.send(2, 4, new Uint8Array(32), 2, 2);
  const imageGraphicLine = (row) => {
    const l = new Line();
    l.add("  ", "gray");
    l.decor = 1;
    l.image = new LineImage(pixels, 2, 4, row, "a.png", "", -1, graphic);
    return l;
  };
  const rows = new Rows();
  const top = new Line();
  top.add("top", "");
  const bottom = new Line();
  bottom.add("bottom", "");
  rows.lines.push(top, imageGraphicLine(0), imageGraphicLine(1), bottom);
  const holder = new Holder();
  const root = new TRoot();
  holder.view.setSource(rows);
  mount(holder, root);
  for (let i = 0; i < 3; i++) {
    frames.flush();
    layout(root, 12, 2, DEFAULT_STYLE);
  }
  holder.view.scrollTo(2);
  for (let i = 0; i < 3; i++) {
    frames.flush();
    layout(root, 12, 2, DEFAULT_STYLE);
  }
  const screen = new Screen(12, 2);
  paint(root, screen, new Clip(0, 0, 12, 2), DEFAULT_STYLE, new Caret(), null);
  eq("a graphics image row scrolled half out draws placeholder cells as spaces", screen.rowText(0, 0, 4), "    ");
  eq("its placeholder fg carries the image id", String(screen.styleAt(2).fg), String(TRUECOLOR_FLAG | (graphic === null ? 0 : graphic.id)));
  eq("its placeholder bg is the default", String(screen.styleAt(2).bg), String(-1));
  const out = diffScreens(new Screen(12, 2), screen);
  ok("the visible row uses its own row mark", out.includes(placeholder(1, 0)) && out.includes(placeholder(1, 1)));
  ok("not the row scrolled out above", !out.includes(placeholder(0, 0)));
  setTerminalGraphics(null);
}

done();
