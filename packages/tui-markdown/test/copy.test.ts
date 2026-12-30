/**
 * @file Copying Markdown-drawn rows as Markdown: inline spans, escaping only where needed, code
 * spans and blocks, tables, whole blocks, decoration sources and the round trip back through the
 * parser and renderer at wide and narrow widths.
 */
import { copyMarkdown } from "../copy.ts";
import { renderMarkdown } from "../markdown.ts";
import { ImageDraw, ImageSource } from "../markdown.ts";
import { Line, LineSource, Run } from "@lightstart/light/native/tui/lines.ts";
import { wrap } from "@lightstart/tui/text.ts";
import { parse, Code, Table } from "@lightstart/markdown";
import { done, eq, ok } from "@lightstart/test/assert.ts";

class LinesSource extends LineSource {
  rows: Line[];

  constructor(rows: Line[]) {
    super();
    this.rows = rows;
  }

  count(): number {
    return this.rows.length;
  }

  line(index: number, _width: number): Line {
    return this.rows[index] ?? new Line();
  }
}

const rowsOf = (text: string, width: number, indent: Run[] = []): Line[] => renderMarkdown(text, width, indent, "");
const all = (lines: Line[], width: number): string => copyMarkdown(new LinesSource(lines), 0, 0, lines.length - 1, -1, width);
const copyOf = (text: string, width: number): string => all(rowsOf(text, width), width);

// Plain rows, without marks, sources or blocks, copy as copyRows did.
{
  const rows = wrap([new Run("the quick brown fox", "")], 10, [new Run("› ", "")], [new Run("  ", "")], "");
  eq("plain wrapped rows join back and leave their prefix out", copyMarkdown(new LinesSource(rows), 0, 0, rows.length - 1, -1, 10), "the quick brown fox");
  eq("a prompt copies as typed", copyMarkdown(new LinesSource(wrap([new Run("2 * 3 snake_case", "")], 40, [new Run("› ", "")], [new Run("  ", "")], "")), 0, 0, 0, -1, 40), "2 * 3 snake_case");
}

// Inline styles.
eq("bold, italic, bold italic, struck, underline and code", copyOf("**b** *i* ***bi*** ~~s~~ <u>u</u> `c`", 100), "**b** *i* ***bi*** ~~s~~ <u>u</u> `c`");
eq("spaces at a span's edges go outside its markers", copyOf("a **b** c", 100), "a **b** c");
eq("a link is text and href", copyOf("[docs](https://example.com/a)", 100), "[docs](https://example.com/a)");
eq("a bold link keeps the outer link", copyOf("**[docs](https://example.com/a)**", 100), "[**docs**](https://example.com/a)");
eq("code inside bold keeps one bold span", copyOf("**a `c` b**", 100), "**a `c` b**");
eq("a code span holding a backtick gets a longer fence", copyOf("x ``a ` b`` y", 100), "x ``a ` b`` y");
eq("a code span with a backtick at its edge is padded", copyOf("x `` `a` `` y", 100), "x `` `a` `` y");
eq("a bare URL copies as it was written", copyOf("see https://example.com/a_b for it", 100), "see https://example.com/a_b for it");
eq("a bare URL over wrapped rows stays one URL", copyOf("https://example.com/a/long/path/that/wraps/over/rows", 20), "https://example.com/a/long/path/that/wraps/over/rows");
eq("a bold bare URL", copyOf("go **https://example.com/a** now", 100), "go **https://example.com/a** now");
eq("an email copies as it was written", copyOf("mail me@example.com", 100), "mail me@example.com");
eq("a bare URL in a line that needs escaping", copyOf("**b** \\*x\\* https://example.com/a_b", 100), "**b** \\*x\\* <https://example.com/a_b>");
eq("a target with a space keeps its angle brackets", copyOf("[a](<b c.md>)", 100), "[a](<b c.md>)");
eq("a selection inside a URL is plain text", copyMarkdown(new LinesSource(rowsOf("see https://example.com/a", 100)), 0, 4, 0, 23, 100), "https://example.com");
eq("ins draws underlined and copies as <u>", copyOf("<ins>words</ins>", 100), "<u>words</u>");

// A span continues across a wrapped row.
eq("bold across a wrapped row", copyOf("prefix **a long bold phrase that wraps over rows** suffix", 24), "prefix **a long bold phrase that wraps over rows** suffix");

// Escaping only where needed.
eq("snake_case and arithmetic stay unescaped", copyOf("snake_case and 2 * 3", 100), "snake_case and 2 * 3");
eq("a literal star in a styled line is escaped", copyOf("**bold** \\*not bold\\*", 100), "**bold** \\*not bold\\*");
eq("a literal bracket in a styled line is escaped", copyOf("**bold** \\[x](y)", 100), "**bold** \\[x\\](y)");

// Code spans and code blocks entirely inside a selection are plain text.
eq("a selection inside a code span is plain", copyMarkdown(new LinesSource(rowsOf("run `npm test --now` now", 100)), 0, 4, 0, 18, 100), "npm test --now");
{
  const lines = rowsOf("before\n```sh\necho one\necho two\n```\nafter", 100);
  const codeText = copyMarkdown(new LinesSource(lines), 1, 0, 2, -1, 100);
  eq("selecting only code block lines gives plain text, no fence", codeText, "echo one\necho two");
  const leaving = copyMarkdown(new LinesSource(lines), 0, 0, 3, -1, 100);
  eq("a selection that leaves a code block fences the covered lines", leaving, "before\n```sh\necho one\necho two\n```\nafter");
  const literal = rowsOf("before\n```\n``` inside\n```\nafter", 100);
  eq("the fence grows when the code holds a fence", copyMarkdown(new LinesSource(literal), 0, 0, literal.length - 1, -1, 100), "before\n````\n``` inside\n````\nafter");
}

// Tables.
{
  const table = "| Name | Count |\n|---|---:|\n| alpha | 1 |\n| beta | 22 |";
  const lines = rowsOf(table, 60);
  const one = copyMarkdown(new LinesSource(lines), 2, 0, 2, -1, 60);
  ok("a selection inside one table row is plain text", one.includes("alpha") && one.includes("│") && !one.includes("| Name |"));
  const many = copyMarkdown(new LinesSource(lines), 2, 0, 3, -1, 60);
  eq("more than one row gives the head and rows touched", many, "| Name | Count |\n| --- | ---: |\n| alpha | 1 |\n| beta | 22 |");
  const left = copyMarkdown(new LinesSource(rowsOf("| a | b |\n|---|---|\n| 1 | 2 |\nnext", 60)), 2, 0, 3, -1, 60);
  eq("leaving the table gives the head and touched rows", left, "| a | b |\n| --- | --- |\n| 1 | 2 |\nnext");
  const bar = copyOf("| a \\| b | c |\n|---|---|\n| 1 | 2 |", 60);
  ok("a bar in a table cell is escaped in the copied row", bar.includes("a \\| b"));
}

// Whole blocks: rules and images.
{
  eq("a rule copies as a Markdown rule", copyOf("before\n\n---\n\nafter", 60), "before\n\n---\n\nafter");
  class Img extends ImageSource {
    image(_src: string, _alt: string, _maxCols: number, _maxRows: number): ImageDraw {
      return ImageDraw.textOf("[image]", "");
    }
  }
  const lines = renderMarkdown("![alt](ok.png)", 40, [], "", [], new Img());
  eq("an image placeholder gives its Markdown once", copyMarkdown(new LinesSource(lines), 0, 0, lines.length - 1, -1, 40), "![alt](ok.png)");
  const linked = renderMarkdown("[![alt](ok.png)](https://example.com/x)", 40, [], "", [], new Img());
  eq("a linked image gives the linked Markdown once", copyMarkdown(new LinesSource(linked), 0, 0, linked.length - 1, -1, 40), "[![alt](ok.png)](https://example.com/x)");
}

// Decoration sources.
{
  eq("lists keep their markers and tasks", copyOf("- one\n- two\n- [x] done\n- [ ] todo", 60), "- one\n- two\n- [x] done\n- [ ] todo");
  eq("an ordered list keeps its numbers", copyOf("1. one\n2. two", 60), "1. one\n2. two");
  eq("a quote keeps its bar", copyOf("> quoted\n> lines", 60), "> quoted\n> lines");
  eq("a nested list keeps its hanging indent", copyOf("- outer\n  - inner", 60), "- outer\n  - inner");
  eq("a quote holding a list keeps both sources", copyOf("> - one\n> - two", 60), "> - one\n> - two");
  const lines = rowsOf("- one\n- two", 60);
  const firstOnly = copyMarkdown(new LinesSource(lines), 0, 2, 0, -1, 60);
  eq("a selection starting at the first content cell of one non-heading line gets no marker", firstOnly, "one");
  const mid = copyMarkdown(new LinesSource(rowsOf("- item", 60)), 0, 4, 0, -1, 60);
  eq("a selection starting in the middle gets no marker", mid, "em");
  const heading = copyOf("## Title", 60);
  eq("a heading copies its hashes", heading, "## Title");
  const insideHeading = copyMarkdown(new LinesSource(rowsOf("## Title", 60)), 0, 0, 0, -1, 60);
  eq("a heading selected from its first content cell still gets its hashes", insideHeading, "## Title");
  const listFence = copyOf("- ```sh\n  one\n  two\n  ```\n- next", 60);
  eq("a fenced block in a list keeps its container sources", listFence, "- ```sh\n  one\n  two\n  ```\n- next");
}

// Round trip: a whole document copied, parsed and rendered again equals the original at 100.
{
  const doc = [
    "# Heading one",
    "",
    "- outer",
    "  - inner **bold** and `code`",
    "- [x] done task",
    "- [ ] open task",
    "",
    "> a quote",
    "> - quoted item",
    ">   continued in the item",
    "",
    "| Name | Count | Note |",
    "|---|---:|:---:|",
    "| alpha | 1 | first |",
    "| beta \\| b | 22 | second |",
    "",
    "```sh",
    "echo one",
    "echo two",
    "```",
    "",
    "See [the docs](https://example.com/docs) and **bold with `code` inside**.",
  ].join("\n");
  const key = (lines: Line[]): string =>
    lines
      .map((l) => {
        const b = l.block;
        return (
          l.runs
            .map((r) => [r.text, r.fg, r.bg, r.bold ? 1 : 0, r.italic ? 1 : 0, r.underline ? 1 : 0, r.dim ? 1 : 0, r.marks, r.href].join("\u001f"))
            .join("\u001e") +
          "\u001d" +
          (l.wrapped ? "w" : "") +
          (b !== null ? b.kind + ":" + b.head + ":" + String(l.blockRow) : "")
        );
      })
      .join("\n");
  const original = rowsOf(doc, 100);
  for (const width of [100, 30]) {
    const copied = copyOf(doc, width);
    const parsed = parse(copied);
    ok("the copied document parses to headings, lists, a table and a code block", parsed.some((b) => b instanceof Table) && parsed.some((b) => b instanceof Code));
    const again = rowsOf(copied, 100);
    eq("round trip at width " + String(width), key(again), key(original));
  }
}

done();
