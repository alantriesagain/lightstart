/**
 * @file Markdown tables in the chat (conversation/table.ts): cells aligned in columns under a bold
 * header and a rule, numbers right-aligned and centered where the delimiter row says so, a table
 * wider than the pane narrowed with its widest cells wrapped onto more rows, more columns than the
 * width holds listed row by row, a bar in `code` or escaped kept in its cell, an indent kept on
 * every line, and a bar line with no delimiter row left as text.
 */
import { ImageDraw, ImageSource, inline, renderMarkdown } from "../markdown.ts";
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

// Colors and underline: headings by level, strong, em, underline, code and links keeping theirs.
{
  const h1 = renderMarkdown("# Title **strong** [link](https://e.com) `code` <u>under</u>", 80, [], "");
  const hRuns = h1[0].runs;
  ok("a heading is bold in its level's color", hRuns.some((r) => r.text.trim() === "Title" && r.bold && r.fg === palette.headingOf(1)));
  ok("a heading's link keeps the link color and a code span the code color", hRuns.some((r) => r.text === "link" && r.fg === palette.link) && hRuns.some((r) => r.text === "code" && r.fg === palette.code));
  const strongInHeading = hRuns.find((r) => r.text === "strong");
  ok("strong inside a heading stays in the heading color", strongInHeading !== undefined && strongInHeading.bold && strongInHeading.fg === palette.headingOf(1));
  const underInHeading = hRuns.find((r) => r.text === "under");
  ok("underline inside a heading stays in the heading color", underInHeading !== undefined && underInHeading.underline && underInHeading.fg === palette.headingOf(1));
  eq("headings of different levels have different colors", [1, 2, 3, 4, 5, 6].map((n) => palette.headingOf(n)).join(","), [palette.heading1, palette.heading2, palette.heading3, palette.heading4, palette.heading5, palette.heading6].join(","));
  eq("heading levels clamp to 1 through 6", palette.headingOf(0) + " " + palette.headingOf(9), palette.heading1 + " " + palette.heading6);
  const p = inline("**b** *i* <u>u</u> <ins>v</ins> **`c`** [**l**](https://e.com)", "", false);
  ok("bold, italic and underline get their palette colors", p.some((r) => r.text === "b" && r.bold && r.fg === palette.strong) && p.some((r) => r.text === "i" && r.italic && r.fg === palette.em) && p.some((r) => r.text === "u" && r.underline && r.fg === palette.underline) && p.some((r) => r.text === "v" && r.underline));
  ok("bold code keeps the code color and its bold attribute", p.some((r) => r.text === "c" && r.bold && r.fg === palette.code));
  ok("a bold link keeps the link color", p.some((r) => r.text === "l" && r.bold && r.fg === palette.link && r.href === "https://e.com"));
  const raw = inline("<u>open <b>raw</b> <U>closed</U> <ins>all</ins>", "", false);
  ok("open tags without their close stay text, other raw HTML stays text", raw.some((r) => r.text === "<u>" && !r.underline) && raw.some((r) => r.text === "open " && !r.underline) && raw.some((r) => r.text === "<b>" && !r.underline) && raw.some((r) => r.text === "raw" && !r.underline) && raw.some((r) => r.text === "closed" && r.underline && r.fg === palette.underline) && raw.some((r) => r.text === "all" && r.underline));
  const tableHead = renderMarkdown("| **Head** | Plain |\n|---|---|\n| *cell* | x |", 60, [], "");
  ok("a table header is bold in the strong color and its cells keep their inline colors", tableHead[0].runs.some((r) => r.text === "Head" && r.bold && r.fg === palette.strong) && tableHead[0].runs.some((r) => r.text === "Plain" && r.bold && r.fg === palette.strong) && tableHead[2].runs.some((r) => r.text === "cell" && r.italic && r.fg === palette.em));
  const dimThinking = renderMarkdown("**bold** plain", 60, [], palette.dim);
  ok("dim text keeps its dim base color and still colors bold", dimThinking[0].runs.some((r) => r.text === "bold" && r.fg === palette.strong) && dimThinking[0].runs.some((r) => r.text === " plain" && r.fg === palette.dim));
}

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

const hrefsOf = (lines: Line[], match: string): string[] => {
  const out: string[] = [];
  for (const l of lines)
    for (const r of l.runs)
      if (r.text.includes(match)) out.push(r.href);
  return out;
};
const linked = renderMarkdown("See [the docs](https://example.com/docs) and <https://example.org/auto> and https://example.net/bare.", 70, [], "");
eq("a link's runs carry its href, autolinks and bare URLs too", hrefsOf(linked, "the docs").concat(hrefsOf(linked, "https://example.org/auto"), hrefsOf(linked, "https://example.net/bare")).join("|"), "https://example.com/docs|https://example.org/auto|https://example.net/bare");
const styledLink = renderMarkdown("[**bold** and `code`](https://example.com/nested)", 70, [], "");
eq("bold and a code span inside a link keep its href", hrefsOf(styledLink, "bold").concat(hrefsOf(styledLink, "code")).join("|"), "https://example.com/nested|https://example.com/nested");
ok("a link is still underlined in the link color", styledLink[0].runs.some((r) => r.text === "bold" && r.bold && r.underline && r.fg === palette.link) && styledLink[0].runs.some((r) => r.text === "code" && r.fg === palette.code));
const wrappedLink = renderMarkdown("[a link long enough to wrap over several rows](https://example.com/long)", 16, [], "");
ok("a link wrapped over rows keeps its href on every row", wrappedLink.length > 1 && hrefsOf(wrappedLink, "link").every((h) => h === "https://example.com/long") && hrefsOf(wrappedLink, "rows").every((h) => h === "https://example.com/long"));
const linkedTable = renderMarkdown("| Site | Note |\n|---|---|\n| [docs](https://example.com/docs) | [more words here](https://example.com/more) |", 24, [], "");
ok("a link in a table cell keeps its href, wrapped or not", hrefsOf(linkedTable, "docs").every((h) => h === "https://example.com/docs") && hrefsOf(linkedTable, "more").every((h) => h === "https://example.com/more") && hrefsOf(linkedTable, "words").every((h) => h === "https://example.com/more"));
const headingList = renderMarkdown("# [Heading link](https://example.com/h)\n- [Item link](https://example.com/i)", 60, [], "");
eq("a link in a heading and in a list item keeps its href", hrefsOf(headingList, "Heading").concat(hrefsOf(headingList, "Item")).join("|"), "https://example.com/h|https://example.com/i");
const unsafe = renderMarkdown("[bad](javascript:alert(1)) [file](file:///etc/passwd)", 60, [], "");
eq("javascript: and file: links carry no href", hrefsOf(unsafe, "bad").concat(hrefsOf(unsafe, "file")).join("|"), "|");
const placed = renderMarkdown("[one](foo.ts:12) [two](foo.ts:12:3) [three](javascript:alert)", 60, [], "");
eq("a file and line is a link, though it reads as a scheme", hrefsOf(placed, "one").concat(hrefsOf(placed, "two"), hrefsOf(placed, "three")).join("|"), "foo.ts:12|foo.ts:12:3|");


class TestImages extends ImageSource {
  calls: string[] = [];
  big = false;
  wide = false;

  override image(src: string, alt: string, maxCols: number, maxRows: number): ImageDraw {
    this.calls.push(src + "|" + alt + "|" + String(maxCols) + "|" + String(maxRows));
    if (src === "wait.png") return ImageDraw.textOf("[image: " + alt + "] press to load from example.com", "example.com");
    if (this.big) return ImageDraw.ready(new Int32Array(100 * 100), 100, 100);
    if (this.wide) return ImageDraw.ready(new Int32Array(100 * 4), 100, 4);
    return ImageDraw.ready(new Int32Array(4 * 6), 4, 6);
  }
}

{
  eq("an image with no source stays its alt text", text(renderMarkdown("![alt](ok.png)", 40, [], "")).join("|"), "alt");
  const images = new TestImages();
  const rows = renderMarkdown("![alt](ok.png)", 40, [], "", [], images);
  eq("an image with a source draws its own rows", String(rows.length) + " " + String(rows[0].image !== null) + " " + String(rows[2].image !== null), "3 true true");
  eq("the source gets the cells available and at most 20 rows", images.calls.join(","), "ok.png|alt|40|20");
  const img = rows[0].image;
  eq("the rows carry the image target, pixel size and row", img === null ? "" : img.target + "|" + String(img.width) + "|" + String(img.height) + "|" + String(rows[1].image === null ? -1 : rows[1].image.row), "ok.png|4|6|1");
  const two = new TestImages();
  eq("several images each get their rows", String(renderMarkdown("![a](ok.png) ![b](ok.png)", 40, [], "", [], two).length) + " " + String(two.calls.length), "6 2");
  const mixed = renderMarkdown("before ![a](ok.png)", 40, [], "", [], new TestImages());
  eq("text comes first and the image rows follow", mixed[0].runs.map((r) => r.text).join("").trim() + "|" + String(mixed[1].image !== null) + "|" + String(mixed.length), "before|true|4");
  const wait = renderMarkdown("![alt](wait.png)", 40, [], "", [], new TestImages());
  eq("a placeholder is one row carrying its target", String(wait.length) + " " + String(wait[0].image === null) + " " + wait[0].runs[0].target + "|" + wait[0].runs.map((r) => r.text).join(""), "1 true wait.png|[image: alt] press to load from example.com");
  ok("the placeholder's link substring is in the link color, all dim", wait[0].runs.some((r) => r.text === "example.com" && r.fg === palette.link && r.dim) && wait[0].runs.every((r) => r.dim));
  const linked = renderMarkdown("[![alt](ok.png)](https://example.com/page)", 40, [], "", [], new TestImages());
  const li = linked[0].image;
  eq("a linked image row has both its href and its target", li === null ? "" : li.href + "|" + li.target, "https://example.com/page|ok.png");
  const listed = renderMarkdown("- ![a](ok.png)", 40, [], "", [], new TestImages());
  eq("an image in a list keeps the item's marker and indent on its rows", listed.map((l) => l.runs.filter((_r, i) => i < l.decor).map((r) => r.text).join("") + ":" + String(l.image !== null)).join("|"), "• :true|  :true|  :true");
  const quoted = renderMarkdown("> ![a](ok.png)", 40, [], "", [], new TestImages());
  eq("an image in a quote keeps the bar on every row", quoted.map((l) => l.runs[0].text).join(""), "│ │ │ ");
  const tableRows = renderMarkdown("| ![a](ok.png) |\n|---|\n| x |", 40, [], "", [], new TestImages());
  ok("an image in a table cell stays text", tableRows.every((l) => l.image === null) && text(tableRows).join("|").includes("a"));
  const headingRows = renderMarkdown("# ![a](ok.png)", 40, [], "", [], new TestImages());
  ok("an image in a heading stays text", headingRows.every((l) => l.image === null) && text(headingRows).join("|") === "a");
  const schemes = new TestImages();
  const altOnly = renderMarkdown("![d](data:image/png;base64,AA) ![f](file:///a.png) ![o](ftp://x/a.png)", 60, [], "", [], schemes);
  ok("data:, file: and other schemes stay alt text", schemes.calls.length === 0 && altOnly.every((l) => l.image === null) && text(altOnly).join("|") === "d f o");
  const big = new TestImages();
  big.big = true;
  const capped = renderMarkdown("![a](ok.png)", 10, [new Run("  ", "")], "", [], big);
  eq("an image fits the width available and at most 20 rows", String(capped.length) + " " + String(capped[0].image === null ? 0 : capped[0].image.cols) + " " + big.calls.join(","), "20 8 ok.png|a|8|20");
  const wide = new TestImages();
  wide.wide = true;
  const narrow = renderMarkdown("![a](ok.png)", 6, [], "", [], wide);
  eq("a wider image is clipped to the cells available", String(narrow[0].image === null ? 0 : narrow[0].image.cols), "6");
}

done();
