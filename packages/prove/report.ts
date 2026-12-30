/** @file Writes results for the terminal: a line for each function and theorem, then why any is not proven. */

import { relative } from "node:path";
import type { Outcome, Result } from "./prove.ts";

const WORDS: Record<Outcome, string> = { proven: "proven", broken: "broken", unproven: "not proven", refused: "not supported", tested: "tested only" };

/** The report of one source file, as lines. */
export const reportLines = (source: string, results: Result[], root: string): string[] => [
  relative(root, source),
  ...results.flatMap((result) => [
    `  ${WORDS[result.outcome].padEnd(13)} ${result.kind === "theorem" ? `"${result.name}"` : result.name}${result.outcome === "proven" && result.kind === "function" ? " is safe" : ""}${result.outcome === "tested" ? ` with ${String(result.held)} inputs` : ""}${result.binary === null ? "" : `, and its binary gives the same ${String(result.binary)} answers`}`,
    ...result.notes.map((note) => `                  ${relative(root, note.place.file)}:${String(note.place.line)}: ${note.text}`),
  ]),
];

/** The last line of a report. */
export const summaryLine = (results: Result[]): string => {
  const count = (outcome: Outcome): number => results.filter((result) => result.outcome === outcome).length;
  return (["proven", "tested", "broken", "unproven", "refused"] as const)
    .filter((outcome) => count(outcome) > 0)
    .map((outcome) => `${String(count(outcome))} ${WORDS[outcome]}`)
    .join(", ");
};
