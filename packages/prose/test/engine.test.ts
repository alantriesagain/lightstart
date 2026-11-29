/** @file The rule engine: existence, substitution, repetition, length and where. */

import { done, eq, ok } from "@lightstart/test/assert.ts";
import { compile, levelFor, lint } from "../engine.js";
import type { Rule } from "../types.ts";

const slice = (text: string, hits: ReturnType<typeof lint>) => hits.map((h) => text.slice(h.start, h.end));

const tell: Rule = { id: "t/tell", extends: "existence", message: "Marketing word: %s.", level: "error", tokens: ["vibrant", "hidden gem", "icônic[oa]"] };
const tellText = "A Vibrant room, a hidden gem, um bar icônico. Vibrantly lit.";
const tellHits = lint(tellText, { rules: [tell] });
eq("existence finds each token at word boundaries", slice(tellText, tellHits).join("|"), "Vibrant|hidden gem|icônico");
eq("the message fills the match", tellHits[0]?.message ?? "", "Marketing word: Vibrant.");
eq("the level is the rule's", tellHits[0]?.level ?? "", "error");
eq("a longer word is not the token", String(lint("Vibrantly lit", { rules: [tell] }).length), "0");

const dash: Rule = { id: "t/dash", extends: "existence", message: "Em dash.", tokens: ["—"], nonword: true };
eq("a nonword token matches inside a word", String(lint("A room—narrow.", { rules: [dash] }).length), "1");
const creator: Rule = { id: "t/creator", extends: "existence", message: "%s", tokens: ["fram\\w*"], exceptions: ["framed"] };
const creatorText = "Framed by the peaks, one frame, framing it.";
eq("an exception drops a match", slice(creatorText, lint(creatorText, { rules: [creator] })).join("|"), "frame|framing");

const swap: Rule = { id: "t/swap", extends: "substitution", message: "Use '%s' for '%m'.", swap: { honor: "honour", sidewalk: "pavement" } };
const swapText = "The honor system on the sidewalk.";
const swapHits = lint(swapText, { rules: [swap] });
eq("substitution carries the swap into the message", swapHits.map((h) => h.message).join("|"), "Use 'honour' for 'honor'.|Use 'pavement' for 'sidewalk'.");
eq("substitution points at each match", slice(swapText, swapHits).join("|"), "honor|sidewalk");

const rep: Rule = { id: "t/rep", extends: "repetition", message: "Repeated '%s'.", exceptions: ["that"] };
const repText = "It is is open. Go go. That that works. Stop. Stop.";
eq("repetition catches an adjacent doubled word", slice(repText, lint(repText, { rules: [rep] })).join("|"), "is is|Go go");

const sentence: Rule = { id: "t/long", extends: "length", unit: "sentence", max: 6, message: "%s words." };
const longText = "Short one. This sentence is quite a bit longer than six words. Fine.";
const longHits = lint(longText, { rules: [sentence] });
eq("a sentence rule fires once", String(longHits.length), "1");
eq("a sentence rule reports its word count", longHits[0]?.message ?? "", "10 words.");
const band: Rule = { id: "t/band", extends: "length", min: 5, max: 8, message: "%s words", where: { fields: ["summary"] } };
eq("a field band sees an under-length value", String(lint("Bar in Botafogo.", { rules: [band], field: "summary" }).length), "1");
eq("a field band ignores another field", String(lint("Bar in Botafogo.", { rules: [band], field: "description" }).length), "0");
eq("a value inside the band passes", String(lint("Bar in Botafogo with forró nights and more.", { rules: [band], field: "summary" }).length), "0");

const where: Rule = {
  id: "t/creator",
  extends: "existence",
  message: "%s",
  tokens: ["drone"],
  where: [
    { models: ["event"], level: "suggestion" },
    { fields: ["pros", "cons"], level: "error" },
    { fields: ["description"], scope: "sentence", level: "warning" },
  ],
};
eq("a field clause wins", levelFor(where, { lang: "en", model: "place", field: "pros", label: true }) ?? "", "error");
eq("a sentence clause runs on a sentence", levelFor(where, { lang: "en", model: "place", field: "description", label: false }) ?? "", "warning");
eq("a sentence clause skips a label", String(levelFor(where, { lang: "en", model: "place", field: "description", label: true })), "null");
eq("the first matching clause wins", levelFor(where, { lang: "en", model: "event", field: "pros", label: true }) ?? "", "suggestion");
eq("no clause, no level", String(levelFor(where, { lang: "en", model: "place", field: "summary", label: false })), "null");
const pt: Rule = { id: "t/pt", extends: "existence", message: "%s", tokens: ["vibrante"], where: { lang: "pt-BR" } };
eq("a language rule runs in its language", String(lint("Um lugar vibrante.", { rules: [pt], lang: "pt-BR" }).length), "1");
eq("a language rule stays out of another", String(lint("Um lugar vibrante.", { rules: [pt], lang: "en" }).length), "0");

const a = compile(["x"]);
a.lastIndex = 5;
const b = compile(["x"]);
ok("compile caches", a === b);
eq("compile resets the regex", String(b.lastIndex), "0");
done();
