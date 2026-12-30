/** @file What the table's pages promise: each one exists, shows rows, and is counted right in the footer. */

import { type Int, type Range, given, theorem } from "@lightstart/prove";
import { clampPage, pageCount, pageRows, rangeOf } from "./table-rows.js";

type Size = Range<0, 1000000>;
type Count = Range<0, 1000000000>;
type Page = Range<1, 1000000000>;

theorem("a page asked for is always one of the pages", (asked: Int, total: Count, size: Size) => {
  const page = clampPage(asked, total, size);
  return page >= 1 && page <= pageCount(total, size);
});

theorem("no page is empty", (rows: unknown[], page: Page, size: Size) => {
  given(rows.length > 0 && rows.length <= 1000000000 && page <= pageCount(rows.length, size));
  return pageRows(rows, page, size).length > 0;
});

theorem("the footer counts the rows the page shows", (rows: unknown[], page: Page, size: Size) => {
  given(rows.length > 0 && rows.length <= 1000000000 && page <= pageCount(rows.length, size));
  const range = rangeOf(page, size, rows.length);
  return range.to - range.from + 1 === pageRows(rows, page, size).length;
});

theorem("the last page ends with the last row", (total: Count, size: Size) => {
  given(total > 0);
  return rangeOf(pageCount(total, size), size, total).to === total;
});
