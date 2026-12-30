/**
 * @file The kitty graphics protocol helpers: which terminals have Unicode
 * placeholders, placeholder cells, chunked sends under/at/over 4096 bytes,
 * and the LRU that frees the longest unpainted image past the byte cap.
 */
import { Screen } from "./screen.ts";
import { Style } from "./style.ts";
import { TerminalGraphics, placeholder, placeholderTerminal, setTerminalGraphics } from "./graphics.ts";
import { done, eq, eqn, ok } from "../assert.ts";

const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
const b64 = (data) => {
  let out = "";
  for (let i = 0; i < data.length; i += 3) {
    const a = data[i];
    const b = i + 1 < data.length ? data[i + 1] : 0;
    const c = i + 2 < data.length ? data[i + 2] : 0;
    out += B64[a >> 2] + B64[((a & 3) << 4) | (b >> 4)];
    out += i + 1 < data.length ? B64[((b & 15) << 2) | (c >> 6)] : "=";
    out += i + 2 < data.length ? B64[c & 63] : "=";
  }
  return out;
};

const chunksOf = (s) => {
  const out = [];
  let at = 0;
  while (at < s.length) {
    if (s.slice(at, at + 3) !== "\x1b_G") break;
    const end = s.indexOf("\x1b\\", at + 3);
    if (end < 0) break;
    const body = s.slice(at + 3, end);
    const semi = body.indexOf(";");
    const control = body.slice(0, semi);
    out.push({ control, payload: body.slice(semi + 1) });
    at = end + 2;
  }
  return out;
};

const flagOf = (control, key) => {
  for (const part of control.split(",")) if (part.startsWith(key + "=")) return part.slice(key.length + 1);
  return "";
};

{
  ok("xterm-kitty has placeholders", placeholderTerminal("xterm-kitty", ""));
  ok("xterm-ghostty has placeholders", placeholderTerminal("xterm-ghostty", ""));
  ok("Ghostty's TERM_PROGRAM has placeholders", placeholderTerminal("xterm-256color", "ghostty"));
  ok("kitty's TERM_PROGRAM has placeholders", placeholderTerminal("xterm-256color", "kitty"));
  ok("xterm-256color does not", !placeholderTerminal("xterm-256color", ""));
  ok("WezTerm does not", !placeholderTerminal("xterm-256color", "WezTerm"));
  ok("Konsole does not", !placeholderTerminal("xterm-256color", "konsole"));
}

{
  eq("placeholder(0,0) is U+10EEEE with the first row and column marks", placeholder(0, 0), "\u{10EEEE}\u0305\u0305");
  eq("placeholder(1,2) uses row 1 and column 2", placeholder(1, 2), "\u{10EEEE}\u030d\u030e");
  eq("placeholder(296,296) uses the last mark", placeholder(296, 296), "\u{10EEEE}\u{1D244}\u{1D244}");
  ok("placeholder strings are cached", placeholder(2, 3) === placeholder(2, 3));
}

{
  const writes = [];
  const g = new TerminalGraphics((s) => writes.push(s));
  eq("graphics start off", String(g.on.value), "false");
  eq("send answers null while off", String(g.send(1, 1, new Uint8Array(4), 1, 1)), "null");
  g.reportQuery(true);
  eq("the query answer alone leaves graphics off until the cell size is known", String(g.on.value), "false");
  g.reportCellSize(9, 18);
  ok("the query and cell size turn graphics on", g.on.value);
  eq("a placement over 297 columns is refused", String(g.send(1, 1, new Uint8Array(4), 298, 1)), "null");
  eq("a placement over 297 rows is refused", String(g.send(1, 1, new Uint8Array(4), 1, 298)), "null");
}

{
  const writes = [];
  const g = new TerminalGraphics((s) => writes.push(s));
  g.reportQuery(true);
  g.reportCellSize(9, 18);
  for (const size of [3000, 3072, 3073]) {
    writes.length = 0;
    const data = new Uint8Array(size);
    for (let i = 0; i < size; i++) data[i] = i & 255;
    const graphic = g.send(10, 20, data, 2, 3);
    ok("send answers a graphic", graphic !== null);
    eqn("send is one write", writes.length, 1);
    const chunks = chunksOf(writes[0]);
    eqn("chunk count for " + String(size) + " bytes", chunks.length, size <= 3072 ? 1 : 2);
    eq("chunks rejoin to the base64 of the bytes", chunks.map((c) => c.payload).join(""), b64(data));
    ok("every chunk is at most 4096 bytes", chunks.every((c) => c.payload.length <= 4096));
    ok("all but the last chunk have m=1", chunks.every((c, i) => flagOf(c.control, "m") === (i < chunks.length - 1 ? "1" : "0")));
    const first = chunks[0].control;
    ok("the first chunk carries the image keys", first.includes("a=T") && first.includes("U=1") && flagOf(first, "t") === "d" && first.includes("f=32") && first.includes("s=10") && first.includes("v=20") && first.includes("i=" + String(graphic === null ? -1 : graphic.id)) && first.includes("c=2") && first.includes("r=3") && first.includes("q=2"));
    if (chunks.length > 1) {
      const later = chunks.slice(1);
      ok("later chunks carry only m and q=2", later.every((c) => {
        const keys = c.control.split(",").map((p) => p.split("=")[0]);
        return keys.length === 2 && keys.includes("m") && keys.includes("q") && flagOf(c.control, "q") === "2";
      }));
    }
  }
}

{
  const writes = [];
  const g = new TerminalGraphics((s) => writes.push(s), 180);
  g.reportQuery(true);
  g.reportCellSize(9, 18);
  const one = g.send(1, 1, new Uint8Array(60), 1, 1);
  const two = g.send(1, 1, new Uint8Array(60), 1, 1);
  const three = g.send(1, 1, new Uint8Array(60), 1, 1);
  ok("three images fit the 180 byte cap", one !== null && one.ready && two !== null && two.ready && three !== null && three.ready);
  if (one !== null) g.touch(one);
  const four = g.send(1, 1, new Uint8Array(60), 1, 1);
  eq("the fourth send evicts the least recently painted image", String(two === null ? true : two.ready) + "|" + String(one === null ? false : one.ready) + "|" + String(three === null ? false : three.ready) + "|" + String(four === null ? false : four.ready), "false|true|true|true");
  ok("the evicted image's delete was written", writes.some((w) => w.includes("a=d,d=I,i=" + String(two === null ? -1 : two.id) + ",q=2")));
  if (three !== null) g.free(three);
  eq("free marks the graphic not ready", String(three === null ? true : three.ready), "false");
  ok("free writes its delete", writes.some((w) => w.includes("a=d,d=I,i=" + String(three === null ? -1 : three.id))));
  g.freeAll();
  ok("freeAll marks every remaining graphic not ready", one === null || !one.ready);
  ok("freeAll marks the last graphic not ready", four === null || !four.ready);
}

{
  const writes = [];
  const g = new TerminalGraphics((s) => writes.push(s));
  g.reportQuery(true);
  g.reportCellSize(9, 18);
  const graphic = g.send(1, 1, new Uint8Array(4), 1, 1);
  const before = graphic === null ? 0 : graphic.usedAt;
  if (graphic !== null) g.touch(graphic);
  ok("touch advances the paint time", graphic !== null && graphic.usedAt > before);
  g.reportQuery(false);
  eq("a no answer turns graphics off", String(g.on.value), "false");
}
{
  const s = new Screen(6, 1);
  s.put(1, 0, placeholder(0, 0), 1, new Style(0x1000000 | 7, -1, 0));
  eq("rowText gives a space for a placeholder cell", s.rowText(0, 0, 4), "    ");
  ok("text gives no private placeholder character", !s.text().includes("\u{10EEEE}"));
}

setTerminalGraphics(null);
done();
