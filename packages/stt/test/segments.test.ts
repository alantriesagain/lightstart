/**
 * @file Merging words: a silence or a sentence end starts a new segment, the
 * words stay in time order, and a segment takes the span of its words.
 */

import { done, eq, eqn } from "@lightstart/test/assert.ts";
import { mergeWords } from "../lib/segments.ts";
import type { SttWord } from "../types.ts";

const word = (text: string, start: number, end: number): SttWord => ({
  text,
  start,
  end,
  confidence: null,
});

const segments = mergeWords([
  word("hello", 0, 0.3),
  word("world", 0.35, 0.6),
  word("again", 2, 2.2),
]);
eqn("a silence starts a second segment", segments.length, 2);
eq("the first segment joins its words", segments[0]?.text ?? "", "hello world");
eqn("the first segment starts at its first word", segments[0]?.start ?? -1, 0);
eqn("the first segment ends at its last word", segments[0]?.end ?? -1, 0.6);
eq("the second segment keeps its word", segments[1]?.text ?? "", "again");
eqn("a segment keeps its words", segments[0]?.words.length ?? -1, 2);

const sentence = mergeWords([word("Hi.", 0, 0.2), word("there", 0.25, 0.4)]);
eqn("a sentence end starts a new segment", sentence.length, 2);
eq("the sentence keeps its punctuation", sentence[0]?.text ?? "", "Hi.");

const wide = mergeWords([word("one", 0, 0.2), word("two", 1, 1.2)], { gapSeconds: 2 });
eqn("a wider gap keeps them together", wide.length, 1);
eq("the wider segment joins both words", wide[0]?.text ?? "", "one two");

const ordered = mergeWords([word("later", 2, 2.2), word("earlier", 0, 0.2)]);
eq("words are put in time order", ordered[0]?.text ?? "", "earlier");

done();
