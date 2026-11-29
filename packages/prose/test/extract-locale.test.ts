// node-only
/** @file A locale module's string values as segments at their place in the source. */

import { done, eq } from "@lightstart/test/assert.ts";
import { flattenLocale, localeSegments } from "../extract/locale.js";

const code = 'export default {\n  nav: { add: "Add", "pt-BR": "Português" },\n  contribute: {\n    done: "Thanks! Submitted for review.",\n    count: { one: "{n} item", other: "{n} items" },\n  },\n  again: "Add",\n};\n';
const tree = { nav: { add: "Add", "pt-BR": "Português" }, contribute: { done: "Thanks! Submitted for review.", count: { one: "{n} item", other: "{n} items" } }, again: "Add" };
const segments = localeSegments({ file: "locales/en.js", code, tree, lang: "en" });
eq("nested and quoted keys flatten", segments.map((s) => s.slug).join("|"), "nav.add|nav.pt-BR|contribute.done|contribute.count.one|contribute.count.other|again");
let exact = true;
for (const s of segments) if (code.slice(s.start, s.start + s.text.length) !== s.text) exact = false;
eq("every segment points at its literal", String(exact), "true");
eq("flattenLocale walks the tree", JSON.stringify(flattenLocale({ a: { b: "x" }, c: "y" })), JSON.stringify([["a.b", "x"], ["c", "y"]]));
done();
