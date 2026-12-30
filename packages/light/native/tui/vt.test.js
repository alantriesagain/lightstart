/**
 * @file `VtScreen` fed with what light's renderer writes gives the same cells
 * as the renderer's front screen, and the parser's targeted cases: split
 * sequences, wrapping, scrolling, erasing, insert and delete, the alternate
 * screen, SGR, OSC callbacks, the modes, a resize, and the input filter.
 */
import { Renderer, TRoot, TInput, TRUECOLOR_FLAG, VtScreen, focusables, html, render } from "./index.ts";
import { done, eq, eqn, ok } from "../assert.ts";
import { TestTerminal } from "./test-terminal.ts";

/**
 * @param {string} name
 * @param {import("./screen.ts").Screen} a
 * @param {import("./screen.ts").Screen} b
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

{
  const term = new TestTerminal();
  const root = new TRoot();
  const tree = (/** @type {string} */ msg, /** @type {string} */ fg) => html`<box border title="pane">
    <text fg=${fg} bg="blue" bold>${msg}</text>
    <text>日本 ok</text>
    <text dim italic strike>styled</text>
    <input value="hi"></input>
  </box>`;
  render(tree("hello", "red"), root);
  const renderer = new Renderer(term, root);
  renderer.start();
  renderer.frame();
  const first = focusables(root, []).find((el) => el instanceof TInput);
  if (!(first instanceof TInput)) throw new Error("no input");
  renderer.setFocus(first);
  renderer.frame();
  render(tree("changed text!!", "green"), root);
  renderer.frame();
  const again = focusables(root, []).find((el) => el instanceof TInput);
  if (!(again instanceof TInput)) throw new Error("no input");
  renderer.setFocus(again);
  renderer.frame();
  const vt = new VtScreen(term.cols, term.rows);
  vt.feed(term.out);
  sameScreen("a light app's frames replay to the same cells", renderer.front, vt.screen);
  ok("the input's cursor is shown", vt.cursorVisible);
  renderer.stop();
}

{
  const split = new VtScreen(10, 3);
  split.feed("ab\x1b[");
  split.feed("31mcd");
  eq("a sequence split across feeds completes", split.screen.text(), "abcd");
  eqn("the split sequence kept its color", split.screen.fg[2], 1);
}

{
  const wrap = new VtScreen(4, 2);
  wrap.feed("abcdef");
  eq("text wraps at the right edge", wrap.screen.text(), "abcd\nef");
  eq("the cursor follows the wrap", String(wrap.cursorX) + "," + String(wrap.cursorY), "2,1");
}

{
  const lf = new VtScreen(3, 2);
  lf.feed("a\r\nb\r\nc");
  eq("LF at the bottom scrolls", lf.screen.text(), "b\nc");
  const reg = new VtScreen(5, 4);
  reg.feed("\x1b[2;3r\x1b[3;1Ha\r\nb\r\nc");
  eq("a scroll region leaves the rows outside it", reg.screen.rowText(0).slice(0, 1) + reg.screen.rowText(1).slice(0, 1) + reg.screen.rowText(2).slice(0, 1), " bc");
}

{
  const ed = new VtScreen(4, 3);
  ed.feed("abcd\r\nefgh\r\nijkl");
  ed.feed("\x1b[2;3H\x1b[K");
  eq("EL 0 clears from the cursor", ed.screen.rowText(1), "ef  ");
  ed.feed("\x1b[2;1Hefgh\x1b[2;3H\x1b[1K");
  eq("EL 1 clears through the cursor", ed.screen.rowText(1), "   h");
  ed.feed("\x1b[3;3H\x1b[1J");
  eq("ED 1 clears the rows above and the cursor's prefix", ed.screen.rowText(2), "   l");
  ed.feed("\x1b[2J");
  eq("ED 2 clears everything", ed.screen.text(), "");
}

{
  const il = new VtScreen(3, 3);
  il.feed("a\r\nb\r\nc");
  il.feed("\x1b[2;1H\x1b[L");
  eq("IL inserts a blank line at the cursor", il.screen.rowText(1) + "/" + il.screen.rowText(2), "   /b  ");
  il.feed("\x1b[M");
  eq("DL deletes the cursor's line", il.screen.rowText(1) + "/" + il.screen.rowText(2), "b  /   ");
}

{
  const alt = new VtScreen(5, 2);
  alt.feed("main");
  alt.feed("\x1b[?1049h");
  alt.feed("alt");
  eq("1049 switches to the alternate screen", alt.screen.text(), "alt");
  ok("the alternate screen mode is on", alt.alternateScreen);
  alt.feed("\x1b[?1049l");
  eq("1049 gives the main screen back", alt.screen.text(), "main");
  ok("the alternate screen mode is off", !alt.alternateScreen);
}

{
  const sgr = new VtScreen(10, 1);
  sgr.feed("\x1b[38;5;196m\x1b[48;2;1;2;3mA");
  eqn("256-color foreground", sgr.screen.fg[0], 196);
  eqn("truecolor background", sgr.screen.bg[0], TRUECOLOR_FLAG | 0x010203);
  sgr.feed("\x1b[0mB");
  eqn("SGR 0 restores the default foreground", sgr.screen.fg[1], -1);
  eqn("SGR 0 restores the default background", sgr.screen.bg[1], -1);
}

{
  const osc = new VtScreen(10, 1);
  let clip = "";
  let noteTitle = "";
  let noteBody = "";
  let bells = 0;
  osc.onClipboard = (text) => {
    clip = text;
  };
  osc.onNotification = (title, body) => {
    noteTitle = title;
    noteBody = body;
  };
  osc.onBell = () => {
    bells++;
  };
  osc.feed("\x1b]52;c;aGk=\x07");
  eq("OSC 52 reaches the clipboard", clip, "hi");
  osc.feed("\x1b]777;notify;Build;Done\x07");
  eq("OSC 777 reaches the notification", noteTitle + "/" + noteBody, "Build/Done");
  osc.feed("\x1b]9;hello\x07");
  eq("OSC 9 reaches the notification", noteBody, "hello");
  osc.feed("\x07");
  eqn("the bell reaches its callback", bells, 1);
  eq("the OSC sequences write no cells", osc.screen.text(), "");

  let privateCode = 0;
  let privateData = "";
  osc.onPrivate = (code, data) => {
    privateCode = code;
    privateData = data;
  };
  osc.feed("\x1b]7737;show;claude-abc\x07");
  eqn("an unhandled OSC number reaches onPrivate", privateCode, 7737);
  eq("with its payload", privateData, "show;claude-abc");
  osc.feed("\x1b]0;a title\x07");
  eq("a title does not reach onPrivate", privateData, "show;claude-abc");
}

{
  const modes = new VtScreen(10, 5);
  modes.feed("\x1b[?1000h\x1b[?1006h\x1b[?2004h\x1b[?1004h\x1b[?2026h\x1b[?25l");
  eq("mouse reporting", String(modes.mouseReporting), "true");
  eqn("mouse mode", modes.mouseMode, 1000);
  eq("mouse encoding", modes.mouseEncoding, "sgr");
  ok("bracketed paste", modes.bracketedPaste);
  ok("focus reports", modes.focusReporting);
  ok("synchronized output", modes.synchronizedOutput);
  ok("cursor hidden", !modes.cursorVisible);
  modes.feed("\x1b[?2026l\x1b[?2004l\x1b[?1006l\x1b[?1000l\x1b[?2025l\x1b[?1049h");
  ok("synchronized output off", !modes.synchronizedOutput);
  ok("bracketed paste off", !modes.bracketedPaste);
  ok("focus reports stay as they were", modes.focusReporting);
  ok("mouse reporting off", !modes.mouseReporting);
  eq("mouse encoding back to x10", modes.mouseEncoding, "x10");
  modes.feed("\x1b[?1049l");
  ok("the alternate screen off", !modes.alternateScreen);
}

{
  const r = new VtScreen(4, 2);
  r.feed("abcd\r\nef");
  r.resize(6, 3);
  eq("resize keeps the columns", r.screen.rowText(0).slice(0, 4) + "/" + r.screen.rowText(1).slice(0, 2), "abcd/ef");
  eq("resize changes the grid", String(r.cols) + "x" + String(r.rows) + " " + String(r.screen.w) + "x" + String(r.screen.h), "6x3 6x3");
}

{
  const ft = new TestTerminal();
  const fr = new TRoot();
  render(html`<box><textarea></textarea></box>`, fr);
  const filterRenderer = new Renderer(ft, fr);
  filterRenderer.start();
  const field = focusables(fr, []).find((el) => el instanceof TInput);
  if (!(field instanceof TInput)) throw new Error("no input");
  filterRenderer.setFocus(field);
  const kept = [];
  filterRenderer.inputFilter = (chunk) => {
    const out = [];
    for (let i = 0; i < chunk.length; i++)
      if (chunk[i] === 0x78) kept.push(chunk[i]);
      else out.push(chunk[i]);
    return new Uint8Array(out);
  };
  for (const fn of ft.inputListeners.slice()) fn(new Uint8Array([0x61, 0x78, 0x62]));
  eqn("the filter kept the x for the app", kept.length, 1);
  eq("the decoder saw the rest", field.value(), "ab");
  filterRenderer.inputFilter = null;
  filterRenderer.stop();
}
{
  const vt = new VtScreen(30, 2);
  vt.feed("hi");
  vt.feed("\x1b_Gi=31,s=1,v=1,a=q,t=d,f=24;AAAA\x1b\\");
  vt.feed("\x1b[16t");
  eq("graphics queries print nothing in a displayed terminal", vt.screen.text(), "hi");
  eq("and leave the cursor where it was", String(vt.cursorX) + "," + String(vt.cursorY), "2,0");
}

done();
