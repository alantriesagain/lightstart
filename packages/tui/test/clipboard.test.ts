/**
 * @file The clipboard's way: OSC 52 unless the terminal is VTE (Guake, GNOME Terminal) with a tool there,
 * "osc52" and "xclip" as config.json says; the OSC 52 text (base64 of UTF-8); the tool and reader
 * found on PATH for the display there is (wl-copy and wl-paste under Wayland, xclip then xsel to
 * copy and xclip to read under X11); the image type read and its extension; a path quoted for sh; a
 * clipboard not configured copies and reads nothing.
 */
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Clipboard, ClipboardReader, findReader, findTool, imageExtension, imageTypeIn, osc52, shellQuote, wayFor } from "../clipboard.ts";
import { done, eq, ok } from "@lightstart/test/assert.ts";

eq("auto: OSC 52, the tool under VTE, OSC 52 under VTE without one", [wayFor("auto", false, true), wayFor("auto", true, true), wayFor("auto", true, false)].join(" "), "osc52 tool osc52");
eq("osc52 and xclip as set; xclip without a tool cannot", [wayFor("osc52", true, true), wayFor("xclip", false, true), "[" + wayFor("xclip", false, false) + "]"].join(" "), "osc52 tool []");
eq("OSC 52: base64 of the UTF-8 text", JSON.stringify(osc52("olá ✓")), JSON.stringify("\u001b]52;c;b2zDoSDinJM=\u0007"));

const bin = mkdtempSync(join(tmpdir(), "light-clip-"));
const tool = (name: string): void => {
  writeFileSync(join(bin, name), "#!/bin/sh\ncat > /dev/null\n");
  chmodSync(join(bin, name), 0o755);
};
eq("no tool on PATH", findTool("/nonexistent:" + bin, true, true) === null ? "none" : "some", "none");
tool("xsel");
eq("xsel under X11", findTool("/nonexistent:" + bin, true, false)?.command ?? "", "xsel");
tool("xclip");
const xclip = findTool(bin, true, false);
eq("xclip before xsel, for the clipboard selection", (xclip?.command ?? "") + " " + (xclip?.args.join(" ") ?? ""), "xclip -selection clipboard");
tool("wl-copy");
eq("wl-copy under Wayland; none without a display", (findTool(bin, true, true)?.command ?? "") + " " + (findTool(bin, false, false) === null ? "none" : "some"), "wl-copy none");

eq("a reader without a tool: xclip under X11", findReader(bin, true, false)?.command ?? "", "xclip");
tool("wl-paste");
eq("Wayland's reader is wl-paste, preferred when both displays are set", findReader(bin, true, true)?.command ?? "", "wl-paste");
eq("and none without a display", findReader(bin, false, false) === null ? "none" : "some", "none");
const wl = new ClipboardReader("wl-paste", true);
eq("the wayland image read leaves the bytes to the redirect", wl.imageShell("image/png", "/tmp/a b.png"), "wl-paste --no-newline --type image/png > '/tmp/a b.png'");
const xclipReader = new ClipboardReader("xclip", false);
eq("the x11 image read quotes a path with a quote and a space", xclipReader.imageShell("image/png", "/tmp/a b'c.png"), "xclip -selection clipboard -t image/png -o > '/tmp/a b'\\''c.png'");
eq("and its text read", xclipReader.textArgs().join(" ") + " | " + wl.textArgs().join(" "), "-selection clipboard -o | --no-newline --type text");
eq("a shell-quoted path", shellQuote("it's here"), "'it'\\''s here'");

eq("png first, then jpeg, webp and gif", [imageTypeIn(["image/webp", "image/png"]), imageTypeIn(["image/gif", "image/jpeg"]), imageTypeIn(["image/webp"]), "[" + imageTypeIn(["text/plain"]) + "]"].join(" "), "image/png image/jpeg image/webp []");
eq("each image type's extension", [imageExtension("image/png"), imageExtension("image/jpeg"), imageExtension("image/webp"), imageExtension("image/gif")].join(","), "png,jpg,webp,gif");
rmSync(bin, { recursive: true, force: true });

const c = new Clipboard();
const written: string[] = [];
c.onWrite = (text: string) => written.push(text);
eq("not configured: nothing copied, nothing said", c.copy("x") + "|" + String(written.length), "|0");
c.mode = "osc52";
ok("osc52: written to the terminal", c.copy("hi") === "" && written.length === 1 && written[0] === osc52("hi"));
done();
