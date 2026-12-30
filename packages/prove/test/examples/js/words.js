/** @import { Int } from "@lightstart/prove" */

const collator = new Intl.Collator("en", { numeric: true });

/** scriptc cannot run the line above, which stands outside this function and runs first. @proven @param {Int} a @param {Int} b @returns {Int} */
export const longer = (a, b) => Math.max(a, b);

/** @param {string} a @param {string} b */
export const inOrder = (a, b) => collator.compare(a, b) <= 0;
