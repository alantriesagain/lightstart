/**
 * @file What the list-like controls share about moving: a step over entries that skips the disabled
 * ones, wrapping or not, and type-ahead, where letters typed close together find the next entry whose
 * label starts with them.
 */

/**
 * The index `delta` entries from `at` over `count`, skipping those `enabled` marks false (an entry it
 * leaves out is enabled). With `loop` it wraps round; without, it stops at the last enabled entry in
 * that direction. Answers `at` when no other enabled entry can be reached, and the first enabled entry
 * from the start (or the end, for a negative `delta`) when `at` is outside the list.
 */
export const stepIndex = (at: number, delta: number, count: number, loop: boolean, enabled: boolean[]): number => {
  if (count <= 0 || delta === 0) return at;
  const open = (i: number): boolean => i >= enabled.length || enabled[i];
  const dir = delta > 0 ? 1 : -1;
  if (at < 0 || at >= count) return firstEnabled(dir > 0 ? 0 : count - 1, dir, count, enabled);
  let left = Math.abs(delta);
  let i = at;
  let landed = at;
  for (let tries = 0; tries < count * Math.abs(delta) && left > 0; tries++) {
    i += dir;
    if (i < 0 || i >= count) {
      if (!loop) break;
      i = i < 0 ? count - 1 : 0;
    }
    if (open(i)) {
      landed = i;
      left--;
    }
  }
  return landed;
};

/** The first enabled index from `from` stepping by `dir` (1 or -1), or -1 when none is. */
export const firstEnabled = (from: number, dir: number, count: number, enabled: boolean[]): number => {
  for (let i = from; i >= 0 && i < count; i += dir) if (i >= enabled.length || enabled[i]) return i;
  return -1;
};

/**
 * Type-ahead over labels. Letters typed within `delay` milliseconds of each other build a prefix; the
 * search starts after the current entry, so the same letter typed again cycles through the entries that
 * start with it. Matching ignores case.
 */
export class Typeahead {
  delay: number;
  private typed: string;
  private last: number;

  constructor(delay = 500) {
    this.delay = delay;
    this.typed = "";
    this.last = 0;
  }

  /** Forget what was typed. */
  reset(): void {
    this.typed = "";
    this.last = 0;
  }

  /**
   * Take `text` typed at `now` (milliseconds) with the cursor at `at`, and answer the index of the
   * entry it finds among `labels` (skipping those `enabled` marks false), or -1.
   */
  type(text: string, now: number, at: number, labels: string[], enabled: boolean[]): number {
    if (text.length === 0 || labels.length === 0) return -1;
    if (now - this.last > this.delay) this.typed = "";
    this.last = now;
    const lower = text.toLowerCase();
    const repeat = this.typed.length > 0 && this.typed === lower.repeat(this.typed.length / lower.length);
    this.typed += lower;
    const needle = repeat && lower.length === 1 ? lower : this.typed;
    const count = labels.length;
    const start = repeat || this.typed.length === lower.length ? at + 1 : at;
    for (let k = 0; k < count; k++) {
      const i = (((start + k) % count) + count) % count;
      if (i < enabled.length && !enabled[i]) continue;
      if (labels[i].toLowerCase().startsWith(needle)) return i;
    }
    return -1;
  }
}
