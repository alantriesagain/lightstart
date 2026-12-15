/**
 * @file Markdown tables in the chat (conversation/table.ts): cells aligned in columns under a bold
 * header and a rule, numbers right-aligned and centered where the delimiter row says so, a table
 * wider than the pane narrowed with its widest cells wrapped onto more rows, more columns than the
 * width holds listed row by row, a bar in `code` or escaped kept in its cell, an indent kept on
 * every line, and a bar line with no delimiter row left as text.
 */
import { inline, renderMarkdown } from "../markdown.ts";
import { cells } from "../table.ts";
import { palette } from "@lightstart/tui/palette.ts";
import { Line, Run } from "@lightstart/light/native/tui/lines.ts";
import { done, eq, ok } from "@lightstart/test/assert.ts";

const text = (lines: Line[]): string[] => lines.map((l) => l.runs.map((r) => r.text).join("").replace(/\s+$/, ""));
const table = "| Name | Count | Note |\n|---|---:|:---:|\n| alpha | 1 | first |\n| beta | 22 | second one |";

const wide = renderMarkdown("Before.\n" + table + "\nAfter.", 60, [], "");
eq(
  "wide enough: columns as wide as their widest cell, the header over a rule, numbers right, the note centered",
  text(wide).join("\n"),
  "Before.\nName  │ Count │    Note\n──────┼───────┼───────────\nalpha │     1 │   first\nbeta  │    22 │ second one\nAfter.",
);
ok("the header is bold, the bars dim", wide[1].runs[0].bold && wide[1].runs.some((r) => r.text === " │ " && r.fg === "gray"));

const narrow = text(renderMarkdown(table, 24, [], ""));
eq("narrowed to the pane: the widest column wraps its cell, the rest aligned under it", narrow.slice(3).join("\n"), "beta  │    22 │  second\n      │       │   one");
ok("a wrapped cell's extra row is marked as a continuation", renderMarkdown(table, 24, [], "")[4].wrapped);

const listed = text(renderMarkdown(table, 20, [], ""));
eq("too many columns for the width: each row as header and value lines, a rule between rows", listed.join("\n"), "Name : alpha\nCount: 1\nNote : first\n────────────────────\nName : beta\nCount: 22\nNote : second one");

const code = text(renderMarkdown("| a \\| b | `x|y` |\n|---|---|\n| 1 | 2 |", 40, [], ""));
eq("an escaped bar and a bar in code stay in their cells", code[0], "a | b │ x|y");
eq("a double-backtick span keeps its bar", cells("| a | ``x|y`` |").join("|"), "a|``x|y``");
const fence = renderMarkdown("```\n" + "x".repeat(60) + "\n```", 20, [], "");
const fenced = text(fence);
eq("a fenced line longer than the pane wraps onto continuation rows, nothing lost", fenced.join("|"), "  " + "x".repeat(18) + "|  " + "x".repeat(18) + "|  " + "x".repeat(18) + "|  " + "x".repeat(6));
ok("every wrapped code row fits the pane and keeps the code background", fence.every((l, i) => (l.runs.map((r) => r.text).join("").length <= 20) && l.bg === palette.codeBg && (i === 0 || l.wrapped)));
const spaced = renderMarkdown("```sh\n" + "--wifi /run/NetworkManager/system-connections/netplan-NM-ca3b0c8a-5a1c-40f7-b814-8ff02e608022-VIVOFIBRA-FCA8.nmconnection" + "\n```", 40, [], "");
const joined = spaced.map((l) => l.runs.slice(l.decor).map((r) => r.text).join("")).join("");
eq("a code line breaks at a space or the width, every character kept", joined, "--wifi /run/NetworkManager/system-connections/netplan-NM-ca3b0c8a-5a1c-40f7-b814-8ff02e608022-VIVOFIBRA-FCA8.nmconnection");
ok("the wrapped code rows are marked as continuations with no inserted joint", spaced.every((l) => l.runs.length > l.decor && !l.runs.slice(0, l.decor).some((r) => r.text.includes("…"))) && spaced.slice(1).every((l) => l.wrapped && l.joint === ""));
const labeled = renderMarkdown("```sh\n" + "x".repeat(60) + "\n```", 20, [], "", [new Run("Claude  ", "")]);
ok("a labelled code block wraps within the pane too", labeled.every((l) => l.runs.map((r) => r.text).join("").length <= 20));

const indented = renderMarkdown(table, 60, [new Run("  │ ", "gray")], "");
ok("every line keeps the indent, the rule included", indented.every((l) => l.runs[0].text === "  │ " && l.decor === 1));

const plain = text(renderMarkdown("| just | text |\nnot a table", 40, [], ""));
eq("a bar line with no delimiter row is text as written", plain.join("\n"), "| just | text |\nnot a table");

const blocks = text(renderMarkdown("# Title\n- one\n- two", 40, [], ""));
eq("headings and list items", blocks.join("|"), "Title|• one|• two");
const rich = inline("**bold** `code` *em*", "", false);
ok("inline bold, code and italic keep their runs", rich.some((r) => r.text === "bold" && r.bold) && rich.some((r) => r.text === "code" && r.fg.length > 0) && rich.some((r) => r.text === "em" && r.italic));

const ragged = text(renderMarkdown("| a | b |\n|---|---|\n| 1 |\n| 2 | 3 | 4 |", 40, [], ""));
eq("a short row is padded and a long one cut to the header's columns", ragged.slice(2).join("\n"), "1 │\n2 │ 3");

const nested = text(renderMarkdown("- outer\n  - inner\n- second", 40, [], ""));
eq("a nested item indents under its parent", nested.join("|"), "• outer|  • inner|• second");
const fencedItem = text(renderMarkdown("- ```\n  one\n  two\n  ```\n- next", 40, [], ""));
eq("an item's marker is on its first line only, a fence in it included", fencedItem.join("|"), "•   one|    two|• next");

const label = [new Run("Claude  ", "")];
const labelled = text(renderMarkdown("This sentence is long enough that it must wrap at forty columns wide.", 40, [new Run("  ", "")], "", label));
ok("a label counts in the width of the line it starts", labelled.every((l) => l.length <= 40) && labelled[0].startsWith("Claude    This"));
eq("a label goes before a list's first marker", text(renderMarkdown("- one\n- two", 40, [], "", label)).join("|"), "Claude  • one|• two");
eq("and before a fence's first line", text(renderMarkdown("```\nx\n```", 40, [], "", label)).join("|"), "Claude    x");

const footnotes = renderMarkdown("Text[^a].\n\n[^a]: A note.", 40, [], "");
const footnoteLines = text(footnotes);
eq("a footnote reference is its number in brackets, the note under a rule", footnoteLines[0] + "|" + footnoteLines[footnoteLines.length - 1], "Text[1].|1. A note.");
ok("the rule stands between them", footnoteLines.some((l) => l.startsWith("─")));
ok("the reference number is dim", footnotes[0].runs.some((r) => r.text === "[1]" && r.dim));

done();
