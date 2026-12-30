import type { Int, Range } from "@lightstart/prove";

/** A place on a grid. */
export interface Point {
  x: Int;
  y: Int;
}

export type Shape = Point & { x: Int };

interface Person {
  name: string;
  age?: Int;
  home: Point | null;
  tags: string[];
}

type Role = "admin" | "member" | "guest";

const ORIGIN: Point = { x: 0, y: 0 };
const LIMITS = { admin: 100, member: 10, guest: 0 };
const STEPS: ReadonlyArray<readonly [Int, Int]> = [[0, 1], [1, 0], [0, -1], [-1, 0]];
const BLOCKED = new Set(["root", "admin", "root"]);

/** @proven */
export const homeOf = (person: Person): Point => person.home ?? ORIGIN;

/** @proven */
export const ageOr = (person: Person | undefined, other: Int): Int => person?.age ?? other;

/** @proven */
export const homeX = (person: Person | null): Int | undefined => person?.home?.x;

/** @proven */
export const renamed = (person: Person, name: string): Person => ({ ...person, name });

/** @proven */
export const isAdult = (person: Person): boolean => person.age !== undefined && person.age >= 18;

/** @proven */
export const limitOf = (role: Role): Int => LIMITS[role];

/** @proven */
export const stepX = (direction: Int): Int => {
  const step = STEPS[direction];
  if (step === undefined) return 0;
  const [x] = step;
  return x;
};

/** @proven */
export const isBlocked = (name: string): boolean => BLOCKED.has(name);

/** @proven */
export const names = (people: Person[]): string[] => people.filter((person) => person.home !== null).map((person) => person.name);

/** @proven */
export const oldest = (people: Person[]): Person | null => {
  let best: Person | null = null;
  for (const person of people) {
    if (person.age === undefined) continue;
    if (best === null || (best.age ?? 0) < person.age) best = person;
  }
  return best;
};

/** @proven */
export const firstTagged = (people: Person[], tag: string): string | undefined => people.find((person) => person.tags.includes(tag))?.name;

/** @proven */
export const firstHome = (people: Person[]): Int => people.findIndex(({ home }) => home !== null);

/** @proven */
export const allNamed = (people: Person[]): boolean => people.every(({ name }) => name.length > 0);

/** @proven */
export const moved = ({ x, y }: Point): Point => {
  const next = { x, y };
  if (next.x < 1000) next.x += 1;
  next.y = 7;
  return next;
};

/** @proven */
export const lookUp = (scores: Record<string, Int>, name: string): Int | undefined => (Object.hasOwn(scores, name) ? scores[name] : undefined);

/** @proven */
export const scored = (scores: Record<string, Int>, name: string): Record<string, Int> => ({ ...scores, last: 1, [name === "__proto__" ? "p" : name]: 2 });

/** @proven */
export const describe = (value: unknown): string => {
  if (typeof value === "string") return "text ".concat(value);
  if (typeof value === "boolean") return value ? "yes" : "no";
  if (value === null || value === undefined) return "nothing";
  if (Number.isSafeInteger(value)) return "whole";
  return typeof value === "number" ? "number" : Array.isArray(value) ? "list" : "other";
};

/** @proven */
export const indexed = (list: Int[]): Int => {
  let found = -1;
  for (const [i, item] of list.entries()) if (item === i) found = i;
  return found;
};

/** @proven */
export const greeting = (name = "you", times?: Int): string => `${name}${times ?? 0}`;

/** @proven */
export const joined = (a: Int[], b: Int[] | null): Int[] => [0, ...a, ...(b ?? []), 1];

/** @proven */
export const pair = (a: Int, b: string): [Int, string] => [a, b];

/** @proven */
export const nested = (rows: Int[][], i: Int, j: Int): Int => rows[i]?.[j] ?? -1;

const Kind = { Land: 0, Sea: 1, Air: 2 } as const;
type Kind = (typeof Kind)[keyof typeof Kind];

const SPEED: Record<Kind, { most: Int; name: string }> = {
  [Kind.Land]: { most: 100, name: "land" },
  [Kind.Sea]: { most: 60, name: "sea" },
  [Kind.Air]: { most: 900, name: "air" },
};

/** @proven */
export const fastest = (kind: Kind): Int => SPEED[kind].most * 2;

/** @proven */
export const kindName = ({ kind = Kind.Sea }: { kind?: Kind }): string => SPEED[kind].name;

const PORTS: Record<string, number> = { ftp: 21, ssh: 22, smtp: 25, dns: 53, http: 80, pop: 110, ntp: 123, imap: 143, https: 443, imaps: 993 };

/** A table of more entries than a proof looks at one by one. @proven */
export const portOf = (scheme: string): Int => (Object.hasOwn(PORTS, scheme) ? (PORTS[scheme] ?? 0) : 0);

/** One entry of it. @proven */
export const securePort = (): Range<1, 1000> => PORTS["https"]!;
