/**
 * @file Screen's diff: a row with no change is skipped, a short unchanged
 * gap inside a changed row is rewritten instead of jumped, and replaying the
 * emitted bytes through VtScreen gives the back buffer after many frames of
 * random edits with wide glyphs and style changes.
 */
import { DEFAULT_STYLE, Screen, Style, VtScreen, diffScreens } from "./index.ts";
import { done, eqn, ok } from "../assert.ts";

/**
 * @param {string} name
 * @param {Screen} a
 * @param {Screen} b
 */
const sameScreen = (name, a, b) => {
  if (a.w !== b.w || a.h !== b.h) {
    ok(name, false);
    return;
  }
  for (let i = 0; i < a.glyph.length; i++)
    if (a.glyph[i] !== b.glyph[i] || a.fg[i] !== b.fg[i] || a.bg[i] !== b.bg[i] || a.attrs[i] !== b.attrs[i]) {
      console.log("  cell " + String(i) + ": " + a.rowText(Math.floor(i / a.w)) + " / " + b.rowText(Math.floor(i / b.w)));
      ok(name, false);
      return;
    }
  ok(name, true);
};

/** @param {string} out */
const cups = (out) => out.split("H").length - 1;

{
  const front = new Screen(12, 1);
  const back = new Screen(12, 1);
  front.put(0, 0, "a", 1, DEFAULT_STYLE);
  front.put(1, 0, "b", 1, DEFAULT_STYLE);
  front.put(2, 0, "c", 1, DEFAULT_STYLE);
  back.copyFrom(front);
  back.put(0, 0, "X", 1, DEFAULT_STYLE);
  back.put(2, 0, "Z", 1, DEFAULT_STYLE);
  eqn("a one-cell gap is rewritten without a second cursor move", cups(diffScreens(front, back)), 1);
}

{
  const front = new Screen(12, 1);
  const back = new Screen(12, 1);
  for (let x = 0; x < 12; x++) {
    front.put(x, 0, "abcdefghijkl"[x], 1, DEFAULT_STYLE);
  }
  back.copyFrom(front);
  back.put(0, 0, "X", 1, DEFAULT_STYLE);
  back.put(6, 0, "Z", 1, DEFAULT_STYLE);
  eqn("a five-cell gap moves the cursor", cups(diffScreens(front, back)), 2);
}

{
  const w = 32;
  const h = 10;
  const front = new Screen(w, h);
  const back = new Screen(w, h);
  const vt = new VtScreen(w, h);
  const styles = [DEFAULT_STYLE, new Style(1, -1, 0), new Style(2, 4, 1), new Style(-1, 3, 8), new Style(0x1000000 | 0x336699, -1, 16)];
  const glyphs = ["a", "z", " ", "1", "日", "本", "語", "\u{1F600}", "❤️", "👍🏽", "─"];
  let seed = 0x12345678;
  const rnd = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 0x100000000;
  };
  for (let frame = 0; frame < 40; frame++) {
    const edits = 1 + Math.floor(rnd() * 60);
    for (let n = 0; n < edits; n++) {
      const x = Math.floor(rnd() * w);
      const y = Math.floor(rnd() * h);
      const g = glyphs[Math.floor(rnd() * glyphs.length)];
      const width = g === "日" || g === "本" || g === "語" || g === "\u{1F600}" || g === "❤️" || g === "👍🏽" ? 2 : 1;
      back.put(x, y, g, width, styles[Math.floor(rnd() * styles.length)]);
      if (rnd() < 0.1) back.put(x, y, " ", 1, DEFAULT_STYLE);
    }
    const out = diffScreens(front, back);
    vt.feed(out);
    sameScreen("frame " + String(frame) + " replays to the back buffer", vt.screen, back);
  }
}

done();
