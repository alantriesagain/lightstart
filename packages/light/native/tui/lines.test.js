/**
 * @file Styled lines: a run's href defaults to "", `restyle` keeps it, and
 * `hrefAt` measures columns in cells with a wide grapheme before the link.
 */
import { Line, Run, hrefAt } from "./index.ts";
import { done, eq } from "../assert.ts";

const run = new Run("x", "");
eq("a run has no href by default", run.href, "");
run.href = "https://example.com";
eq("restyle keeps the href", run.restyle("yz").href, "https://example.com");

const line = new Line();
line.add("猫", "");
const link = line.add("docs", "cyan");
link.href = "https://example.com/docs";
eq("the wide grapheme takes its two cells", hrefAt(line, 0) + "|" + hrefAt(line, 1), "|");
eq("the link starts after the wide grapheme", hrefAt(line, 2), "https://example.com/docs");
eq("the link lasts four cells", hrefAt(line, 5) + "|" + hrefAt(line, 6), "https://example.com/docs|");

done();
