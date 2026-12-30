/** @import { Int } from "@lightstart/prove" */

/**
 * @proven
 * @param {Int} value
 * @param {Int} low
 * @param {Int} high
 * @returns {Int}
 */
export const clamp = (value, low, high) => Math.max(low, Math.min(value, high));

/**
 * @proven
 * @param {Int} year
 * @returns {boolean}
 */
export const isLeapYear = (year) => (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;

/**
 * @proven
 * @param {Int} rows
 * @param {Int} size
 * @returns {Int}
 */
export function pageCount(rows, size) {
  if (rows <= 0 || size <= 0) return 0;
  return Math.floor(rows / size) + (rows % size > 0 ? 1 : 0);
}

/**
 * @proven
 * @param {Int} index
 * @param {Int} count
 * @returns {Int}
 */
export function wrap(index, count) {
  if (count <= 0) return 0;
  const rest = index % count;
  return rest < 0 ? rest + count : rest;
}

/**
 * @proven
 * @param {Int[]} list
 * @param {Int} otherwise
 * @returns {Int}
 */
export function largest(list, otherwise) {
  if (list.length === 0) return otherwise;
  let best = /** @type {Int} */ (list[0]);
  for (const item of list) if (item > best) best = item;
  return best;
}

/**
 * @proven
 * @param {readonly Int[]} list
 * @param {Int} limit
 * @returns {Int}
 */
export function countOver(list, limit) {
  let count = 0;
  for (const item of list)
    if (item > limit) count++;

  return count;
}

/**
 * @proven
 * @param {Int[]} list
 * @param {Int} wanted
 * @returns {Int}
 */
export function indexOf(list, wanted) {
  for (let i = 0; i < list.length; i++)
    if (list[i] === wanted) return i;

  return -1;
}

/**
 * @proven
 * @param {Int[]} list
 * @returns {Int[]}
 */
export function reversed(list) {
  /** @type {Int[]} */
  const out = [];
  for (let i = list.length - 1; i >= 0; i--) out.push(list[i]);
  return out;
}

/**
 * @proven
 * @param {Int[]} list
 * @returns {boolean}
 */
export function inOrder(list) {
  for (let i = 1; i < list.length; i++)
    if (list[i - 1] > list[i]) return false;

  return true;
}

/**
 * @proven
 * @param {Int[]} list
 * @returns {Int[]}
 */
export function largestLast(list) {
  const out = [...list];
  for (let i = 1; i < out.length; i++) {
    const left = out[i - 1];
    const right = out[i];
    if (left > right) {
      out[i - 1] = right;
      out[i] = left;
    }
  }
  return out;
}
