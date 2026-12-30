/**
 * @file Copying Markdown-drawn rows as Markdown: `copyMarkdown` takes the rows and cells a
 * selection covers and rebuilds the Markdown they stand for from what the runs and lines
 * remember (`marks`, decoration `source`, and the shared `LineBlock` of code blocks, tables,
 * rules and images). Rows without any of those copy exactly as `copyRows` copies them.
 */
import { CodeSpan, Del, Em, FootnoteRef, HardBreak, Image, Inline, InlineHtml, Link, SoftBreak, Strong, Text, WikiLink, parseInline } from "@lightstart/markdown";
import { Line, LineBlock, LineSource, Run } from "@lightstart/light/native/tui/lines.ts";
import { graphemes, graphemeWidth, stringWidth } from "@lightstart/light/native/tui/width.ts";

interface Cell {
  ch: string;
  marks: string;
  href: string;
  escape: boolean;
}

class RowSel {
  index: number;
  line: Line;
  fromCell: number;
  toCell: number;

  constructor(index: number, line: Line, fromCell: number, toCell: number) {
    this.index = index;
    this.line = line;
    this.fromCell = fromCell;
    this.toCell = toCell;
  }
}

class Group {
  rows: RowSel[] = [];

  first(): RowSel {
    return this.rows[0];
  }

  last(): RowSel {
    return this.rows[this.rows.length - 1];
  }

  block(): LineBlock | null {
    for (const r of this.rows) if (r.line.block !== null) return r.line.block;
    return null;
  }

  meta(): boolean {
    for (const r of this.rows) {
      if (r.line.block !== null) return true;
      for (const run of r.line.runs) {
        if (run.marks.length > 0 || run.source.length > 0 || run.href.length > 0) return true;
      }
    }
    return false;
  }
}

interface Decor {
  width: number;
  parts: string[];
  sources: string;
}

const decorOf = (line: Line): Decor => {
  let width = 0;
  const parts: string[] = [];
  const n = Math.min(line.decor, line.runs.length);
  for (let i = 0; i < n; i++) {
    const r = line.runs[i];
    width += stringWidth(r.text);
    if (r.source.length > 0) parts.push(r.source);
  }
  return { width, parts, sources: parts.join("") };
};

const hasMark = (marks: string, letter: string): boolean => marks.indexOf(letter) >= 0;

const canonMarks = (marks: string): string =>
  (hasMark(marks, "b") ? "b" : "") + (hasMark(marks, "i") ? "i" : "") + (hasMark(marks, "s") ? "s" : "") + (hasMark(marks, "u") ? "u" : "") + (hasMark(marks, "c") ? "c" : "");

const rowTextOf = (line: Line, from: number, to: number): string => {
  if (line.image !== null) return "";
  let out = "";
  let at = 0;
  line.runs.forEach((r: Run, i: number) => {
    for (const g of graphemes(r.text)) {
      if (i >= line.decor && at >= from && (to < 0 || at < to)) out += g;
      at += graphemeWidth(g);
    }
  });
  return out;
};

const plainRowsText = (rows: RowSel[]): string => {
  let out = "";
  let wrote = false;
  for (const r of rows) {
    if (r.line.image !== null && r.line.block === null) continue;
    if (wrote) out += r.line.wrapped ? r.line.joint : "\n";
    out += rowTextOf(r.line, r.fromCell, r.toCell).replace(/\s+$/, "");
    wrote = true;
  }
  return out;
};

const rowCells = (line: Line, from: number, to: number): Cell[] => {
  const out: Cell[] = [];
  if (line.image !== null) return out;
  let at = 0;
  line.runs.forEach((r: Run, i: number) => {
    for (const g of graphemes(r.text)) {
      if (i >= line.decor && at >= from && (to < 0 || at < to)) out.push({ ch: g, marks: r.marks, href: r.href, escape: false });
      at += graphemeWidth(g);
    }
  });
  return out;
};

const groupCells = (group: Group): Cell[] => {
  const out: Cell[] = [];
  let first = true;
  for (const r of group.rows) {
    const cells = rowCells(r.line, r.fromCell, r.toCell);
    if (!first) {
      const joint = r.line.wrapped ? r.line.joint : "";
      if (joint.length > 0) {
        const prev = out.length > 0 ? out[out.length - 1] : null;
        const next = cells.length > 0 ? cells[0] : null;
        const marks = prev !== null ? prev.marks : next !== null ? next.marks : "";
        const href = prev !== null ? prev.href : next !== null ? next.href : "";
        for (const g of graphemes(joint)) out.push({ ch: g, marks, href, escape: false });
      }
    }
    for (const c of cells) out.push(c);
    first = false;
  }
  return out;
};

const SPECIAL = "\\`*_[]<>~!:@.";

const escapeChar = (ch: string): string => (SPECIAL.indexOf(ch) >= 0 ? "\\" + ch : ch);

const codeSpanText = (text: string): string => {
  let maxRun = 0;
  let run = 0;
  for (const ch of text) {
    if (ch === "`") run++;
    else {
      run = 0;
    }
    if (run > maxRun) maxRun = run;
  }
  const fence = "`".repeat(maxRun + 1);
  const spaced = text.startsWith(" ") && text.endsWith(" ") && !/^ +$/.test(text);
  const pad = spaced || text.startsWith("`") || text.endsWith("`") ? " " : "";
  return fence + pad + text + pad + fence;
};

const textOf = (cells: Cell[]): string => {
  let text = "";
  for (const c of cells) text += c.ch;
  return text;
};

/** A link's target as Markdown writes it: in angle brackets when it holds a space or its parentheses do not pair. */
const linkTarget = (href: string): string => {
  let depth = 0;
  let paired = true;
  for (const ch of href) {
    if (ch === "(") depth++;
    if (ch === ")") depth--;
    if (depth < 0) paired = false;
  }
  return paired && depth === 0 && !/\s/.test(href) ? href : "<" + href + ">";
};

/** The text of a link that is its own address (a bare URL, an email), else "". */
const bareLink = (core: Cell[], href: string): string => {
  const text = textOf(core);
  if (text !== href && "mailto:" + text !== href) return "";
  for (const c of core) if (c.marks !== core[0].marks || hasMark(c.marks, "c")) return "";
  return text;
};

const DIMS = ["link", "b", "i", "s", "u"];

const stripEdges = (cells: Cell[]): { lead: string; core: Cell[]; trail: string } => {
  let l = 0;
  let r = cells.length;
  while (l < r && cells[l].ch === " ") l++;
  while (r > l && cells[r - 1].ch === " ") r--;
  let lead = "";
  let trail = "";
  for (let i = 0; i < l; i++) lead += cells[i].ch;
  for (let i = r; i < cells.length; i++) trail += cells[i].ch;
  return { lead, core: cells.slice(l, r), trail };
};

const renderDim = (cells: Cell[], d: number): string => {
  if (cells.length === 0) return "";
  if (d < DIMS.length) {
    const dim = DIMS[d];
    let out = "";
    let i = 0;
    while (i < cells.length) {
      const isLink = dim === "link";
      const value = isLink ? cells[i].href : hasMark(cells[i].marks, dim) ? "1" : "";
      let j = i + 1;
      while (j < cells.length) {
        const v = isLink ? cells[j].href : hasMark(cells[j].marks, dim) ? "1" : "";
        if (v !== value) break;
        j++;
      }
      const group = cells.slice(i, j);
      if (value.length === 0) out += renderDim(group, d + 1);
      else {
        const e = stripEdges(group);
        if (e.core.length === 0) out += e.lead + e.trail;
        else {
          const bare = isLink ? bareLink(e.core, value) : "";
          if (bare.length > 0) {
            // As written; in angle brackets once the line needs escaping, where a backslash would break it.
            const ch = e.core.some((c: Cell) => c.escape) ? "<" + bare + ">" : bare;
            out += e.lead + renderDim([{ ch, marks: e.core[0].marks, href: "", escape: false }], d + 1) + e.trail;
            i = j;
            continue;
          }
          const inner = renderDim(e.core, d + 1);
          if (isLink) out += e.lead + "[" + inner + "](" + linkTarget(value) + ")" + e.trail;
          else if (dim === "b") out += e.lead + "**" + inner + "**" + e.trail;
          else if (dim === "i") out += e.lead + "*" + inner + "*" + e.trail;
          else if (dim === "s") out += e.lead + "~~" + inner + "~~" + e.trail;
          else out += e.lead + "<u>" + inner + "</u>" + e.trail;
        }
      }
      i = j;
    }
    return out;
  }
  let out = "";
  let i = 0;
  while (i < cells.length) {
    const code = hasMark(cells[i].marks, "c");
    let j = i + 1;
    while (j < cells.length && hasMark(cells[j].marks, "c") === code) j++;
    if (code) {
      let text = "";
      for (let k = i; k < j; k++) text += cells[k].ch;
      out += codeSpanText(text);
    } else {
      for (let k = i; k < j; k++) out += cells[k].escape ? escapeChar(cells[k].ch) : cells[k].ch;
    }
    i = j;
  }
  return out;
};

const addMark = (marks: string, letter: string): string => canonMarks(marks + letter);

const underlineTagOf = (node: Inline, close: boolean): string => {
  if (!(node instanceof InlineHtml)) return "";
  const m = close ? /^<\/(u|ins)>$/i.exec(node.text) : /^<(u|ins)>$/i.exec(node.text);
  return m !== null ? m[1].toLowerCase() : "";
};

const underlineCloseIn = (nodes: Inline[], start: number, tag: string): number => {
  let depth = 1;
  for (let i = start + 1; i < nodes.length; i++) {
    if (underlineTagOf(nodes[i], false) === tag) depth++;
    if (underlineTagOf(nodes[i], true) === tag) {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
};

const flattenInline = (nodes: Inline[], marks: string, href: string, out: Cell[]): void => {
  for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i];
    const pushText = (text: string, m: string): void => {
      for (const g of graphemes(text)) out.push({ ch: g, marks: m, href, escape: false });
    };
    if (node instanceof Strong) flattenInline(node.children, addMark(marks, "b"), href, out);
    else if (node instanceof Em) flattenInline(node.children, addMark(marks, "i"), href, out);
    else if (node instanceof Del) flattenInline(node.children, addMark(marks, "s"), href, out);
    else if (node instanceof CodeSpan) pushText(node.text, addMark(marks, "c"));
    else if (node instanceof Link) flattenInline(node.children, marks, node.href, out);
    else if (node instanceof Text) pushText(node.text, marks);
    else if (node instanceof Image) pushText(node.alt, marks);
    else if (node instanceof WikiLink) pushText(node.display, marks);
    else if (node instanceof FootnoteRef) pushText("[" + String(node.number) + "]", marks);
    else if (node instanceof InlineHtml) {
      const tag = underlineTagOf(node, false);
      if (tag.length > 0) {
        const close = underlineCloseIn(nodes, i, tag);
        if (close >= 0) {
          flattenInline(nodes.slice(i + 1, close), addMark(marks, "u"), href, out);
          i = close;
          continue;
        }
      }
      pushText(node.text, marks);
    }
    else if (node instanceof HardBreak || node instanceof SoftBreak) pushText("\n", marks);
  }
};

const trimTrailingSpaces = (cells: Cell[]): Cell[] => {
  let n = cells.length;
  while (n > 0 && cells[n - 1].ch === " ") n--;
  return cells.slice(0, n);
};

const sameCells = (a: Cell[], b: Cell[]): boolean => {
  const x = trimTrailingSpaces(a);
  const y = trimTrailingSpaces(b);
  if (x.length !== y.length) return false;
  for (let i = 0; i < x.length; i++) {
    if (x[i].ch !== y[i].ch) return false;
    if (x[i].ch === " ") continue;
    if (canonMarks(x[i].marks) !== canonMarks(y[i].marks)) return false;
    if (x[i].href !== y[i].href) return false;
  }
  return true;
};

const markdownOfCells = (cells: Cell[]): string => {
  const expected = cells.map((c: Cell) => ({ ch: c.ch, marks: c.marks, href: c.href, escape: false }));
  const at = (text: string): Cell[] => {
    const out: Cell[] = [];
    flattenInline(parseInline(text), "", "", out);
    return out;
  };
  const plain = renderDim(cells, 0).replace(/ +$/, "");
  if (sameCells(expected, at(plain))) return plain;
  for (const c of cells) if (!hasMark(c.marks, "c") && SPECIAL.indexOf(c.ch) >= 0) c.escape = true;
  return renderDim(cells, 0).replace(/ +$/, "");
};

/** Whether the cells are all of one link and are a piece of its own address (a URL being copied). */
const insideAddress = (cells: Cell[]): boolean => {
  if (cells.length === 0 || cells[0].href.length === 0) return false;
  const href = cells[0].href;
  return cells.every((c: Cell) => c.href === href) && href.indexOf(textOf(cells)) >= 0;
};

const LIST_MARKER = /^(?:- |\d+\. |- \[[ xX]\] |\d+\. \[[ xX]\] )$/;

const markerToHanging = (parts: string[]): string => {
  const out = parts.slice();
  for (let i = out.length - 1; i >= 0; i--) {
    if (LIST_MARKER.test(out[i])) {
      out[i] = " ".repeat(out[i].length);
      break;
    }
  }
  return out.join("");
};

const isHeadingParts = (parts: string[]): boolean => {
  for (const p of parts) if (/^#{1,6} $/.test(p)) return true;
  return false;
};

const sourceFor = (group: Group, first: boolean, groupCount: number): string => {
  const r = group.first();
  const d = decorOf(r.line);
  if (!first) return d.sources;
  if (r.line.wrapped) return "";
  const fromCell = r.fromCell;
  if (fromCell < d.width) return d.sources;
  if (fromCell === d.width) {
    if (isHeadingParts(d.parts)) return d.sources;
    if (groupCount > 1) return d.sources;
  }
  return "";
};

const fenceOf = (lines: string[]): string => {
  let maxRun = 0;
  for (const line of lines) {
    let run = 0;
    for (const ch of line) {
      if (ch === "`") run++;
      else run = 0;
      if (run > maxRun) maxRun = run;
    }
  }
  return "`".repeat(Math.max(3, maxRun + 1));
};

const codePlain = (groups: Group[]): string[] => {
  const out: string[] = [];
  for (const g of groups) {
    let text = "";
    let wrote = false;
    for (const r of g.rows) {
      if (wrote) text += r.line.wrapped ? r.line.joint : "\n";
      text += rowTextOf(r.line, r.fromCell, r.toCell).replace(/\s+$/, "");
      wrote = true;
    }
    out.push(text);
  }
  return out;
};

const copyMarkdownImpl = (source: LineSource, from: number, fromCell: number, to: number, toCell: number, width: number): string => {
  const groups: Group[] = [];
  const last = Math.min(to, source.count() - 1);
  let prevIndex = -1;
  for (let i = Math.max(0, from); i <= last; i++) {
    const line = source.line(i, width);
    if (line.image !== null && line.block === null) continue;
    const row = new RowSel(i, line, i === from ? fromCell : 0, i === to ? toCell : -1);
    if (groups.length > 0 && line.wrapped && prevIndex === i - 1) groups[groups.length - 1].rows.push(row);
    else {
      const g = new Group();
      g.rows.push(row);
      groups.push(g);
    }
    prevIndex = i;
  }
  const out: string[] = [];
  const seenWhole: LineBlock[] = [];
  let gi = 0;
  while (gi < groups.length) {
    const g = groups[gi];
    const block = g.block();
    if (block === null) {
      if (!g.meta()) {
        out.push(plainRowsText(g.rows));
        gi++;
        continue;
      }
      const cells = groupCells(g);
      const d = decorOf(g.first().line);
      const prefix = sourceFor(g, gi === 0, groups.length);
      const codeOnly = cells.length > 0 && cells.every((c: Cell) => hasMark(c.marks, "c")) && g.first().fromCell >= d.width;
      if (codeOnly || (groups.length === 1 && insideAddress(cells))) {
        out.push(textOf(cells));
      } else {
        out.push(prefix + markdownOfCells(cells));
      }
      gi++;
      continue;
    }
    let gj = gi + 1;
    while (gj < groups.length && groups[gj].block() === block) gj++;
    const run = groups.slice(gi, gj);
    if (block.kind === "whole") {
      if (seenWhole.indexOf(block) < 0) {
        seenWhole.push(block);
        out.push(sourceFor(g, gi === 0, groups.length) + block.head);
      }
    } else if (block.kind === "code") {
      const leaves = gi > 0 || gj < groups.length;
      if (!leaves) {
        for (const line of codePlain(run)) out.push(line);
      } else {
        const contents = codePlain(run);
        const fence = fenceOf(contents);
        const firstParts = decorOf(run[0].first().line).parts;
        const firstSrc = sourceFor(run[0], gi === 0, groups.length);
        out.push(firstSrc + fence + block.head);
        for (let k = 0; k < run.length; k++) {
          const src = k === 0 ? (firstSrc.length > 0 ? markerToHanging(firstParts) : "") : sourceFor(run[k], gi + k === 0, groups.length);
          out.push(src + contents[k]);
        }
        const lastG = run[run.length - 1];
        const lastSrc = sourceFor(lastG, gi + run.length - 1 === 0, groups.length);
        const lastParts = decorOf(lastG.first().line).parts;
        const closing = lastSrc.length > 0 ? markerToHanging(lastParts) : "";
        out.push(closing + fence);
      }
    } else {
      const blockRow = run[0].first().line.blockRow;
      let oneRow = true;
      for (const r of run) for (const row of r.rows) if (row.line.blockRow !== blockRow) oneRow = false;
      const leaves = gi > 0 || gj < groups.length;
      if (oneRow && !leaves) {
        for (const line of codePlain(run)) out.push(line);
      } else {
        const touched: number[] = [];
        for (const r of run) {
          for (const row of r.rows) {
            const br = row.line.blockRow;
            if (br >= 0 && touched.indexOf(br) < 0) touched.push(br);
          }
        }
        const lines = block.head.split("\n");
        for (const br of touched) if (br < block.rows.length) lines.push(block.rows[br]);
        const firstSrc = sourceFor(g, gi === 0, groups.length);
        let restSrc = firstSrc;
        const firstParts = decorOf(g.first().line).parts;
        if (g.rows.length > 1) restSrc = decorOf(g.rows[1].line).sources;
        else if (gj < groups.length) restSrc = decorOf(groups[gj].first().line).sources;
        else if (firstParts.length > 0) restSrc = markerToHanging(firstParts);
        for (let k = 0; k < lines.length; k++) out.push((k === 0 ? firstSrc : restSrc) + lines[k]);
      }
    }
    gi = gj;
  }
  const trimmed: string[] = [];
  for (const line of out) {
    const parts = line.split("\n");
    for (const p of parts) trimmed.push(p.replace(/\s+$/, ""));
  }
  return trimmed.join("\n");
};

/** The Markdown a copy of rows `from` (from cell `fromCell`) to `to` (before cell `toCell`, -1 the end) gives. */
export const copyMarkdown = (source: LineSource, from: number, fromCell: number, to: number, toCell: number, width: number): string => {
  return copyMarkdownImpl(source, from, fromCell, to, toCell, width);
};
