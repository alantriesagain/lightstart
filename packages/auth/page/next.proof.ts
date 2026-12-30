/** @file What `safeNext` promises, for every string there is. */

import { type Int, codes, given, theorem } from "@lightstart/prove";
import { safeNext } from "./next.ts";

/** A unit no browser drops or reads as `/`: not a control character, DEL or `\\`. */
const plain = (code: Int): boolean => code >= 32 && code !== 127 && code !== 92;

const onThisSite = (path: string): boolean => path.startsWith("/") && !path.startsWith("//") && codes(path).every(plain);

theorem("never leaves the site", (target: string | null | undefined) => onThisSite(safeNext(target)));

theorem("keeps every target on this site", (target: string) => {
  given(onThisSite(target));
  return safeNext(target) === target;
});
