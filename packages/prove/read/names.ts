/**
 * @file Names in Lean for a file's variables. Each is quoted, so that no word
 * Lean reserves can clash with it, and two variables never share one.
 */

/** A maker of names, for one function or theorem. */
export const createNames = (): ((source: string) => string) => {
  const used = new Map<string, number>();
  return (source) => {
    const count = (used.get(source) ?? 0) + 1;
    used.set(source, count);
    return `«${source}${count === 1 ? "" : `'${String(count)}`}»`;
  };
};

/** `name` with `mark` added, as another name of its own. */
export const markName = (name: string, mark: string): string => `${name.slice(0, -1)}'${mark}»`;

/** Whether Lean can hold `source` at all: letters, digits, `_` and `$`. */
export const isPlainName = (source: string): boolean => /^[A-Za-z_$][\w$]*$/.test(source);
