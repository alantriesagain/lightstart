/**
 * @lightstart/stt/lib/segments: group time-stamped words into segments where
 * a silence or the end of a sentence breaks the run.
 */

import type { MergeOptions, SttSegment, SttWord } from "../types.ts";

const DEFAULT_GAP_SECONDS = 0.8;

const ENDS_SENTENCE = /[.!?]["')\]]*$/;

/** Merge words, in time order, into segments separated by a gap or a sentence end. */
export const mergeWords = (words: SttWord[], options: MergeOptions = {}): SttSegment[] => {
  const gapSeconds = options.gapSeconds ?? DEFAULT_GAP_SECONDS;
  const ordered = [...words].sort((left, right) => left.start - right.start);
  const segments: SttSegment[] = [];
  let current: SttSegment | null = null;
  for (const word of ordered) {
    if (word.text.trim() === "") continue;
    const startsNew = current === null || word.start - current.end > gapSeconds || ENDS_SENTENCE.test(current.text);
    if (startsNew || current === null) {
      current = { text: word.text, start: word.start, end: word.end, words: [word] };
      segments.push(current);
      continue;
    }
    current.text = `${current.text} ${word.text}`;
    current.end = word.end;
    current.words.push(word);
  }
  return segments;
};
