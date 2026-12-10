import { BACKGROUND_QUERY, KITTY_KEYS_OFF, KITTY_KEYS_ON } from "./ansi.ts";
import { Terminal, enterSequence, leaveSequence } from "./terminal.ts";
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

done();
