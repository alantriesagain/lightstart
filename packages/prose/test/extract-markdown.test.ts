/** @file A markdown body as the words a reader sees, with a way back to the raw text. */

import { done, eq, ok } from "@lightstart/test/assert.ts";
import { plainText, withoutCode } from "../extract/markdown.js";

const body = "## Where\n\nWe meet at the **top** of the steps, see [the map](https://x.y/map).\n\n- Bring `cash`\n- Stay late\n\n> Rain cancels it.\n";
const { text, map } = plainText(body, 100);
eq("markup is dropped and words stay", text, "Where\n\nWe meet at the top of the steps, see the map.\n\nBring cash\nStay late\n\nRain cancels it.\n");
const at = text.indexOf("top");
eq("a word maps back to the raw body", body.slice(map[at] - 100, map[at] - 100 + 3), "top");
const cash = text.indexOf("cash");
eq("a code span's word maps back", body.slice(map[cash] - 100, map[cash] - 100 + 4), "cash");
eq("the map covers every character", String(map.length), String(text.length));

const snake = plainText("Use posto_9 and 3 * 4, not a*b.").text;
eq("snake_case and arithmetic stay", snake, "Use posto_9 and 3 * 4, not a*b.");

const doc = "Run `light prose` now.\n\n~~~js\nconst a = 1;\n~~~\n\nKeep ``a ` b`` out and this in.\n";
const out = withoutCode(doc);
eq("withoutCode keeps the length", String(out.length), String(doc.length));
eq("withoutCode keeps the line breaks", String(out.split("\n").length), String(doc.split("\n").length));
ok("withoutCode blanks fenced code", !/const a/.test(out));
ok("withoutCode blanks code spans", !/a ` b/.test(out));
ok("the prose around code stays", /Run +now\.\n/.test(out) && /Keep +out and this in\./.test(out));
done();
