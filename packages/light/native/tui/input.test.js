import { InputDecoder, KeyEvent, Terminal, TerminalGraphics } from "./index.ts";
import { done, eq, ok } from "../assert.ts";

/** @type {string[]} */
const got = [];
const dec = new InputDecoder((/** @type {KeyEvent} */ e) => {
  got.push(e.describe());
});
dec.escTimeoutMs = 0;
/** @param {string} s */
const feed = (s) => {
  got.length = 0;
  dec.pushText(s);
  return got.join(" ");
};

eq("plain text", feed("ab"), "a b");
eq("utf8 graphemes", feed("hé\u{1F600}é"), "h é \u{1F600} é");
eq("enter tab backspace", feed("\r\t\x7f"), "enter tab backspace");
eq("ctrl letters", feed("\x03\x01\x0a"), "ctrl+c ctrl+a ctrl+j");
eq("arrows CSI", feed("\x1b[A\x1b[B\x1b[C\x1b[D"), "up down right left");
eq("arrows SS3", feed("\x1bOA\x1bOH"), "up home");
eq("modified arrows", feed("\x1b[1;5A\x1b[1;2C\x1b[1;3D"), "ctrl+up shift+right alt+left");
eq("tilde keys", feed("\x1b[3~\x1b[5~\x1b[6~\x1b[15~\x1b[24~"), "delete pageup pagedown f5 f12");
eq("shift tab", feed("\x1b[Z"), "shift+tab");
eq("alt+char", feed("\x1bx"), "alt+x");
eq("alt+enter", feed("\x1b\r"), "alt+enter");
eq("kitty u", feed("\x1b[13;2u\x1b[97;5u"), "shift+enter ctrl+a");
eq("kitty escape", feed("\x1b[27u"), "escape");
eq("kitty ctrl+i is a char, not tab", feed("\x1b[105;5u"), "ctrl+i");
eq("kitty ctrl+m is a char, not enter", feed("\x1b[109;5u"), "ctrl+m");
eq("kitty ctrl+[ is a char, not escape", feed("\x1b[91;5u"), "ctrl+[");
eq("kitty alt+enter", feed("\x1b[13;3u"), "alt+enter");
eq("kitty ctrl+shift+a", feed("\x1b[97;6u"), "ctrl+shift+a");
eq("kitty super is ignored", feed("\x1b[97;9u"), "a");
eq("kitty shift is taken from the modifier, not the code", feed("\x1b[97:65;2u"), "shift+a");
eq("kitty release is ignored", feed("\x1b[97;1:3u"), "");
eq("kitty repeat is a press", feed("\x1b[97;1:2u"), "a");
eq("kitty f13 from the private use area", feed("\x1b[57376u"), "f13");
eq("kitty keypad digits and symbols", feed("\x1b[57399u\x1b[57413u\x1b[57414u"), "0 + enter");
eq("kitty keypad arrows", feed("\x1b[57417;5u\x1b[57421u"), "ctrl+left pageup");
eq("kitty keypad delete", feed("\x1b[57426u"), "delete");
eq("xterm modifyOtherKeys", feed("\x1b[27;5;97~\x1b[27;2;13~"), "ctrl+a shift+enter");
eq("paste", feed("\x1b[200~hello\r\nworld\x1b[201~"), "paste(11)");
got.length = 0;
dec.pushText("\x1b[");
dec.pushText("1;5");
dec.pushText("B");
eq("split sequence", got.join(" "), "ctrl+down");
got.length = 0;
dec.pushText("\x1b[200~ab");
dec.pushText("c\x1b[201");
dec.pushText("~x");
eq("split paste", got.join(" "), "paste(3) x");
got.length = 0;
dec.pushText("\x1b");
dec.flushEscape();
eq("lone escape via flush", got.join(" "), "escape");
got.length = 0;
dec.pushText("\x1b\x1b");
dec.flushEscape();
eq("escape escape", got.join(" "), "escape escape");
eq("text after sequences", feed("\x1b[Aq"), "up q");
got.length = 0;
const bytes = new Uint8Array([0x68, 0xc3]);
dec.push(bytes);
dec.push(new Uint8Array([0xa9, 0x21]));
eq("utf8 split across chunks", got.join(" "), "h é !");

/** @type {string[]} */
const mouse = [];
dec.onMouse = (e) => {
  mouse.push(e.type + "@" + String(e.x) + "," + String(e.y) + ":" + String(e.button) + (e.ctrl ? "+ctrl" : "") + (e.shift ? "+shift" : "") + (e.alt ? "+alt" : ""));
};
dec.onWheel = (e) => {
  mouse.push("wheel" + String(e.delta) + "@" + String(e.x) + "," + String(e.y));
};
got.length = 0;
dec.pushText("\x1b[<0;10;5M\x1b[<0;10;5m");
eq("sgr press and release", mouse.join(" "), "mousedown@9,4:0 mouseup@9,4:0");
mouse.length = 0;
dec.pushText("\x1b[<2;1;1M\x1b[<18;3;3M\x1b[<6;3;3m");
eq("buttons and modifiers", mouse.join(" "), "mousedown@0,0:2 mousedown@2,2:2+ctrl mouseup@2,2:2+shift");
mouse.length = 0;
dec.pushText("\x1b[<32;7;8M\x1b[<64;7;8M\x1b[<65;7;9M");
eq("motion and wheel", mouse.join(" "), "mousemove@6,7:0 wheel-1@6,7 wheel1@6,8");
mouse.length = 0;
dec.pushText("\x1b[<35;4;2M");
eq("motion with no button held is a hover", mouse.join(" "), "mousehover@3,1:0");
mouse.length = 0;
dec.pushText("\x1b[<0;10");
dec.pushText(";5Mq");
eq("split mouse report then text", mouse.join(" ") + " " + got.join(" "), "mousedown@9,4:0 q");

got.length = 0;
dec.pushText("\x1b[I\x1b[Oq");
eq("focus reports with no listener type nothing", got.join(" "), "q");
const backgrounds = [];
dec.onBackground = (hex) => {
  backgrounds.push(hex);
};
dec.pushText("\x1b]11;rgb:ffff/ffff/ffff\x1b\\");
eq("OSC 11 with ST and 4-digit channels", backgrounds.join(" "), "#ffffff");
dec.pushText("\x1b]11;rgb:ff/80/00\x07");
eq("OSC 11 with BEL and 2-digit channels", backgrounds.join(" "), "#ffffff #ff8000");
dec.pushText("\x1b]11;rgb:f/abc/7\x1b\\");
eq("OSC 11 with 1- and 3-digit channels", backgrounds.join(" "), "#ffffff #ff8000 #ffab77");
backgrounds.length = 0;
dec.pushText("\x1b]11;rgb:1a2b/3c4d/");
dec.pushText("5e6f\x1b\\");
eq("OSC 11 split across reads", backgrounds.join(" "), "#1a3c5e");
eq("an unhandled OSC is swallowed", feed("\x1b]52;c;Zm9v\x07x"), "x");
eq("a DCS is swallowed", feed("\x1bP1$r0m\x1b\\y"), "y");
eq("an APC is swallowed", feed("\x1b_foo\x1b\\z"), "z");
eq("an OSC 11 reply is never text", feed("\x1b]11;rgb:0000/0000/0000\x07q"), "q");

const term = new Terminal();
const heard = [];
term.onFocusChange((focused) => {
  heard.push(focused ? "in" : "out");
});
eq("before any report the focus is unknown", String(term.focused), "-1");
dec.onFocusReport = (focused) => term.reportFocus(focused);
got.length = 0;
dec.pushText("\x1b[O\x1b[Ix\x1b[O");
eq("focus reports reach the terminal's listeners", heard.join(" ") + " " + got.join(" "), "out in out x");
eq("the terminal keeps the latest report", String(term.focused), "0");

{
  const g = new TerminalGraphics();
  const replies = [];
  const sizes = [];
  dec.onGraphicsReply = (ok) => {
    replies.push(ok);
    g.reportQuery(ok);
  };
  dec.onCellSize = (width, height) => {
    sizes.push(String(width) + "x" + String(height));
    g.reportCellSize(width, height);
  };
  got.length = 0;
  dec.pushText("\x1b_Gi=31;OK\x1b\\");
  eq("the graphics OK reply is kept", replies.join(","), "true");
  ok("graphics stay off until the cell size is known", !g.on.value);
  dec.pushText("\x1b[6;18;");
  dec.pushText("9t");
  eq("a split cell size reply is kept as width by height", sizes.join(","), "9x18");
  ok("the reply and cell size turn graphics on", g.on.value);
  dec.pushText("\x1b_Gi=31;O");
  dec.pushText("K\x1b\\");
  eq("an APC reply split across reads is kept", replies.join(","), "true,true");
  dec.pushText("\x1b_Gi=31;ENOTSUPPORTED\x1b\\");
  eq("an error answer for i=31 is a no", replies.join(","), "true,true,false");
  ok("and keeps graphics off", !g.on.value);
  dec.pushText("\x1b_Gi=99;OK\x1b\\");
  eq("another image id is swallowed", replies.join(","), "true,true,false");
  eq("the graphics replies deliver no keys", got.join(" "), "");
  dec.onGraphicsReply = null;
  dec.onCellSize = null;
  got.length = 0;
  dec.pushText("x\x1b_foo\x1b\\y");
  eq("other APC strings still swallow", got.join(" "), "x y");
}

done();
