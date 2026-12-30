import { BACKGROUND_QUERY, KITTY_KEYS_OFF, KITTY_KEYS_ON } from "./ansi.ts";
import { Terminal, enterBytes, enterSequence, graphicsEnabled, leaveSequence } from "./terminal.ts";
import { CELL_SIZE_QUERY, GRAPHICS_QUERY } from "./graphics.ts";
import { done, eq, ok } from "../assert.ts";

eq("the kitty push", KITTY_KEYS_ON, "\x1b[>1u");
eq("the kitty pop", KITTY_KEYS_OFF, "\x1b[<u");
eq("the background query", BACKGROUND_QUERY, "\x1b]11;?\x1b\\");

ok("start pushes the kitty keyboard", enterSequence(true).includes(KITTY_KEYS_ON));
ok("start leaves it alone when opted out", !enterSequence(false).includes(KITTY_KEYS_ON));
ok("start asks for the background", enterSequence(true).includes(BACKGROUND_QUERY));
ok("leave pops the kitty keyboard", leaveSequence(true).includes(KITTY_KEYS_OFF));
ok("leave leaves it alone when it was not pushed", !leaveSequence(false).includes(KITTY_KEYS_OFF));
ok("leave still restores the alt screen", leaveSequence(true).includes("\x1b[?1049l"));

const term = new Terminal();
eq("the background starts empty", term.background.value, "");
term.setBackground("#112233");
eq("the background signal keeps the answer", term.background.value, "#112233");

{
  const plain = "\x1b[22;0t\x1b[?1049h\x1b[?25l\x1b[?2004h\x1b[?1000h\x1b[?1002h\x1b[?1003h\x1b[?1006h\x1b[?1004h\x1b[2J\x1b[H\x1b]11;?\x1b\\";
  eq("xterm-256color enter bytes are unchanged", enterBytes(false, graphicsEnabled("xterm-256color", "", "", "truecolor", false)), plain);
  eq("the old enter sequence is unchanged", enterSequence(false), plain);
  ok("xterm-kitty turns graphics on", graphicsEnabled("xterm-kitty", "", "", "truecolor", false));
  eq("xterm-kitty enter adds the two queries after the enter sequence", enterBytes(false, graphicsEnabled("xterm-kitty", "", "", "truecolor", false)), plain + GRAPHICS_QUERY + CELL_SIZE_QUERY);
  eq("the graphics query", GRAPHICS_QUERY, "\x1b_Gi=31,s=1,v=1,a=q,t=d,f=24;AAAA\x1b\\");
  eq("the cell size query", CELL_SIZE_QUERY, "\x1b[16t");
  ok("LIGHT_GRAPHICS=0 leaves graphics off", !graphicsEnabled("xterm-kitty", "", "0", "truecolor", false));
  ok("NO_COLOR leaves graphics off", !graphicsEnabled("xterm-kitty", "", "", "truecolor", true));
  ok("a non-truecolor terminal leaves graphics off", !graphicsEnabled("xterm-kitty", "", "", "256", false));
  ok("WezTerm leaves graphics off", !graphicsEnabled("xterm-256color", "WezTerm", "", "truecolor", false));
}

done();
