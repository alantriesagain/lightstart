/** @file Words, sentences and paragraphs with their offsets. */

import { done, eq, ok } from "@lightstart/test/assert.ts";
import { isLabel, paragraphs, sentences, words } from "../tokenizer.js";
import type { Token } from "../types.ts";

const slice = (text: string, tokens: Token[]) => tokens.map((t) => text.slice(t.start, t.end));

const text = "Rio's best-known spot, {count} places, R$ 20 at Posto 9.";
const w = words(text);
eq("a word keeps its apostrophe and hyphen", w.map((t) => t.text).join("|"), "Rio's|best-known|spot|places|R|20|at|Posto|9");
eq("every word slices back to itself", slice(text, w).join("|"), w.map((t) => t.text).join("|"));
ok("four words is not a label", !isLabel("Free and always open"));
ok("two words is a label", isLabel("Ticketed entry"));

const sentenceText = "Dr. Silva opens at 5.30. The room fills up! Go early… Cash only. R$ 20";
const s = sentences(sentenceText);
eq("sentences split on terminal punctuation, not abbreviations or decimals", s.map((t) => t.text).join("|"), "Dr. Silva opens at 5.30.|The room fills up!|Go early…|Cash only.|R$ 20");
eq("every sentence slices back to itself", slice(sentenceText, s).join("|"), s.map((t) => t.text).join("|"));

const quoted = 'She said "no." Then left. The e.g. list continues here. Done.';
eq("a closing quote stays with its sentence and a lowercase continuation does not split", sentences(quoted).map((t) => t.text).join("|"), 'She said "no."|Then left.|The e.g. list continues here.|Done.');

const runs = "First one.\nStill first.\n\n  Second one.  \n\n\nThird.";
const p = paragraphs(runs);
eq("paragraphs are runs between blank lines", p.map((t) => t.text).join("|"), "First one.\nStill first.|Second one.|Third.");
eq("paragraph offsets slice back", slice(runs, p).join("|"), p.map((t) => t.text).join("|"));
done();
