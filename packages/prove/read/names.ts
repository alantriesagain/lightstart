/**
 * @file Names in Lean for a file's variables. Each is quoted, so that no word
 * Lean reserves can clash with it, and two variables never share one.
 */

/** Names the generated Lean uses itself. A variable of the source called one of these is numbered from 2, so it is never taken for it. */
const OWN = new Set(["turn", "item", "inputs", "min", "max", "decide", "pure", "default", "throw", "size", "id", "not", "some", "none", "true", "false"]);

/** A maker of names, for one function or theorem. */
export const createNames = (): ((source: string) => string) => {
  const used = new Map<string, number>();
  return (source) => {
    const count = (used.get(source) ?? (source.length === 1 || OWN.has(source) ? 1 : 0)) + 1;
    used.set(source, count);
    return `«${source}${count === 1 ? "" : `'${String(count)}`}»`;
  };
};

/** `name` with `mark` added, as another name of its own. */
export const markName = (name: string, mark: string): string => `${name.slice(0, -1)}'${mark}»`;

/** Whether Lean can hold `source` at all: letters, digits, `_` and `$`. */
export const isPlainName = (source: string): boolean => /^[A-Za-z_$][\w$]*$/.test(source);
