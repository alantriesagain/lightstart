/**
 * @file Text measurement and wrapping: widths grow with text and size, bold is wider, monospace is
 * a fixed advance, wrap keeps lines inside the width and maxLines ends in an ellipsis.
 */
import { done, eq, ok } from "@lightstart/test/assert.ts";
import { ellipsize, measure, wrap } from "../text.ts";

const style = { size: 12 } as const;
const bold = { size: 12, weight: "bold" } as const;

ok("measure grows with text", measure("aa", style) > measure("a", style));
ok("measure grows with size", measure("a", { size: 24 }) > measure("a", { size: 12 }));
ok("bold is wider than regular", measure("Hello world", bold) > measure("Hello world", style));
ok("monospace is length × 0.61 × size", measure("hello", { size: 10, mono: true }) === 5 * 0.61 * 10);

{
  const width = 90;
  const lines = wrap("alpha beta gamma delta epsilon", width, style);
  ok("wrap makes more than one line", lines.length > 1);
  ok("wrap never exceeds the width", lines.every((line) => measure(line, style) <= width));
  eq("wrap keeps every word", lines.join(" "), "alpha beta gamma delta epsilon");
}

{
  const width = 50;
  const lines = wrap("supercalifragilisticexpialidocious", width, style);
  ok("an over-long word is cut into several lines", lines.length > 1);
  ok("every cut line fits inside the width", lines.every((line) => measure(line, style) <= width));
  eq("cutting keeps every character", lines.join(""), "supercalifragilisticexpialidocious");
}

{
  const text = "alpha beta gamma delta epsilon zeta eta theta";
  const lines = wrap(text, 70, style, 2);
  eq("maxLines keeps at most the lines asked for", String(lines.length), "2");
  ok("maxLines ellipsizes the last line", (lines[1] ?? "").endsWith("…"));
  ok("maxLines lines still fit the width", lines.every((line) => measure(line, style) <= 70));
}

eq("ellipsize leaves fitting text whole", ellipsize("short", 500, style), "short");
{
  const shortened = ellipsize("a much longer line of text", 80, style);
  ok("ellipsize shortens an overflowing line with an ellipsis", shortened.endsWith("…"));
  ok("ellipsize keeps the result inside the width", measure(shortened, style) <= 80);
}

done();
