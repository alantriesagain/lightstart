import type { Int, Range } from "@lightstart/prove";

const SEPARATOR = "::";
const LEVELS = ["low", "middle", "high"] as const;

/** @proven */
export const initial = (name: string): string => (name === "" ? "?" : name.slice(0, 1));

/** @proven */
export function countSlashes(path: string): Int {
  let count = 0;
  for (let i = 0; i < path.length; i++) if (path.charCodeAt(i) === 47) count++;
  return count;
}

/** @proven */
export const hasScheme = (url: string): boolean => url.startsWith("ab") || url.endsWith("://") || url.includes("//");

/** @proven */
export const before = (text: string, mark: string): string => {
  const at = text.indexOf(mark);
  return at === -1 ? text : text.slice(0, at);
};

/** @proven */
export const afterLast = (text: string, mark: string): string => text.slice(text.lastIndexOf(mark) + 1);

/** @proven */
export const middle = (text: string, from: Int, to: Int): string => `${text.slice(from, to)}|${text.substring(from, to)}`;

/** @proven */
export const label = (name: string, count: Int, on: boolean): string => `${name}${SEPARATOR}${count} ${on}`;

/** @proven */
export const letterAt = (text: string, i: Int): string | undefined => text[i];

/** @proven */
export const lastLetter = (text: string): string => text.at(-1) ?? "none";

/** @proven */
export const isLevel = (text: string): boolean => LEVELS.some((level) => level === text);

/** @proven */
export const rank = (level: (typeof LEVELS)[number]): Int => {
  switch (level) {
    case "low":
      return 1;
    case "middle":
      return 2;
    default:
      return 3;
  }
};

/** @proven */
export const charOf = (text: string, i: Int): string => text.charAt(i === 9007199254740991 ? 0 : i);

/** @proven */
export const sameStart = (a: string, b: string): boolean => a.startsWith(b) || b.endsWith(a);

/** @proven */
export const parts = (text: string, by: string): string[] => text.split(by);

/** @proven */
export const glued = (words: string[], by: string): string => words.join(by);

/** @proven */
export const folder = (path: string): string => path.split("/")[0]!;

/** @proven */
export const slug = (title: string): string =>
  title
    .split(" ")
    .filter((word) => word !== "")
    .join("-");

/** An end that is undefined is the end of the text. @proven */
export const shortened = (text: string, most: Range<0, 1000> | undefined): string => text.slice(0, most ? most + 1 : undefined).substring(0, most);
