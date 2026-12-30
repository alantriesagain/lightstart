/**
 * @file Names in Lean for a file's variables: plain where Lean reads them as
 * they are, and marked where they would clash. Two variables never share one.
 */

const TAKEN = new Set(
  ("abbrev at attribute axiom by calc case class def deriving do elab else end example export extends finally for forall from fun have if import in inductive infix instance let macro match mut mutual namespace nomatch notation open opaque partial postfix prefix private protected pure rec return section set show structure suffices syntax termination then theorem this throw try universe unless unsafe using variable where while with sorry decide not and or true false min max " + "k s r h step bind id").split(" "),
);

/** A maker of names, for one function or theorem. */
export const createNames = (): ((source: string) => string) => {
  const used = new Map<string, number>();
  return (source) => {
    const plain = /^[a-z][a-zA-Z0-9]*$/.test(source) && !TAKEN.has(source);
    const base = plain ? source : `v_${source.replace(/_/g, "__").replace(/\$/g, "_d")}`;
    const count = (used.get(base) ?? 0) + 1;
    used.set(base, count);
    return count === 1 ? base : `${base}_${String(count)}`;
  };
};

/** Whether Lean can hold `source` at all: letters, digits, `_` and `$`. */
export const isPlainName = (source: string): boolean => /^[A-Za-z_$][\w$]*$/.test(source);
