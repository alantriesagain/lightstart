/**
 * @file Markdown as terminal lines over one parser (`@lightstart/markdown`). Each source line is
 * rendered on its own (a soft break starts a new line, as Claude writes one paragraph per line):
 * headings bold and colored, list items with a bullet and a hanging indent, quotes behind a bar,
 * fenced code on a tinted background wrapped onto continuation rows, tables in columns (table.ts),
 * rules as a line; inline code, bold, italic, links, images, wiki links and raw HTML styled. Raw HTML stays
 * text.
 *
 * A label goes as it is on a first line that is not a wrapped paragraph (a fence, a rule).
 */
import { palette } from "@lightstart/tui/palette.ts";
import { Line, Run } from "@lightstart/light/native/tui/lines.ts";
import { expandTabs, wrap } from "@lightstart/tui/text.ts";
import { graphemes, graphemeWidth, stringWidth } from "@lightstart/light/native/tui/width.ts";
import { HlState, languageForFence, TOKEN_COLORS, tokenizeLine } from "@lightstart/highlight";
import {
  Code,
  CodeSpan,
  Del,
  Em,
  FootnoteRef,
  Footnotes,
  HardBreak,
  Heading,
  Html,
  Image,
  InlineHtml,
  Link,
  List,
  Paragraph,
  Quote,
  Rule,
  SoftBreak,
  Strong,
  Text,
  WikiLink,
  parse,
  parseInline,
} from "@lightstart/markdown";
import type { Block, Inline } from "@lightstart/markdown";
import { Table, renderTable } from "./table.ts";

const makeRun = (text: string, fg: string, bold: boolean, italic: boolean, underline: boolean, dim: boolean): Run => {
  const r = new Run(text, fg);
  r.bold = bold;
  r.italic = italic;
  r.underline = underline;
  r.dim = dim;
  return r;
};

const addInline = (out: Run[], nodes: Inline[], fg: string, bold: boolean, italic: boolean, underline: boolean, dim: boolean): void => {
  for (const node of nodes) {
    if (node instanceof Strong) addInline(out, node.children, fg, true, italic, underline, dim);
    else if (node instanceof Em) addInline(out, node.children, fg, bold, true, underline, dim);
    else if (node instanceof Del) addInline(out, node.children, fg, bold, italic, underline, true);
    else if (node instanceof Text) out.push(makeRun(node.text, fg, bold, italic, underline, dim));
    else if (node instanceof CodeSpan) out.push(makeRun(node.text, palette.code, bold, italic, false, dim));
    else if (node instanceof Link) addInline(out, node.children, palette.link, bold, italic, true, dim);
    else if (node instanceof Image) out.push(makeRun(node.alt, fg, bold, italic, underline, dim));
    else if (node instanceof WikiLink) out.push(makeRun(node.display, fg, bold, italic, underline, dim));
    else if (node instanceof FootnoteRef) out.push(makeRun("[" + node.number + "]", palette.dim, bold, italic, underline, true));
    else if (node instanceof InlineHtml) out.push(makeRun(node.text, fg, bold, italic, underline, dim));
    else if (node instanceof HardBreak) out.push(makeRun("\n", fg, bold, italic, underline, dim));
    else if (node instanceof SoftBreak) out.push(makeRun("\n", fg, bold, italic, underline, dim));
  }
};

/** Inline styles over one line of text, as runs on top of `fg`. */
export const inline = (text: string, fg: string, bold: boolean): Run[] => {
  const out: Run[] = [];
  addInline(out, parseInline(text), fg, bold, false, false, false);
  return out;
};

const spaces = (n: number): Run[] => (n > 0 ? [new Run(" ".repeat(n), "")] : []);

/** Pieces of one code source line, each at most `firstRoom` (then `restRoom`) cells, every character kept. */
const codeChunks = (text: string, firstRoom: number, restRoom: number): { text: string; from: number; to: number }[] => {
  const gs = graphemes(text);
  const starts: number[] = [];
  let at = 0;
  for (const g of gs) {
    starts.push(at);
    at += g.length;
  }
  starts.push(at);
  if (gs.length === 0) return [{ text: "", from: 0, to: 0 }];
  const chunks: { text: string; from: number; to: number }[] = [];
  let pos = 0;
  while (pos < gs.length) {
    const room = Math.max(1, chunks.length === 0 ? firstRoom : restRoom);
    let fit = pos;
    let used = 0;
    while (fit < gs.length) {
      const w = graphemeWidth(gs[fit]);
      if (used + w > room && fit > pos) break;
      used += w;
      fit++;
      if (used >= room) break;
    }
    if (fit >= gs.length) {
      chunks.push({ text: text.slice(starts[pos], starts[gs.length]), from: starts[pos], to: starts[gs.length] });
      break;
    }
    let brk = fit;
    for (let i = fit - 1; i > pos; i--) {
      if (gs[i] === " ") {
        brk = i;
        break;
      }
    }
    if (brk <= pos) brk = Math.min(gs.length, pos + 1);
    chunks.push({ text: text.slice(starts[pos], starts[brk]), from: starts[pos], to: starts[brk] });
    pos = brk;
  }
  return chunks;
};

const prefixWidth = (runs: Run[]): number => {
  let w = 0;
  for (const r of runs) w += stringWidth(r.text);
  return w;
};

const renderCode = (block: Code, width: number, lead: Run[], indent: Run[], fg: string, out: Line[]): void => {
  const language = languageForFence(block.info);
  const state = new HlState();
  if (block.text.length === 0) return;
  const restRoom = Math.max(1, width - prefixWidth(indent) - 2);
  const firstRoom = Math.max(1, width - prefixWidth(lead) - 2);
  let first = true;
  for (const source of block.text.split("\n")) {
    const expanded = expandTabs(source);
    const tokens = language.length === 0 ? [] : tokenizeLine(language, expanded, state);
    const chunks = first ? codeChunks(expanded, firstRoom, restRoom) : codeChunks(expanded, restRoom, restRoom);
    for (let c = 0; c < chunks.length; c++) {
      const chunk = chunks[c];
      const prefix = first && c === 0 ? lead : indent;
      const l = new Line();
      for (const r of prefix) l.runs.push(r);
      l.add("  ", fg);
      l.decor = prefix.length + 1;
      if (language.length === 0) l.add(chunk.text, fg);
      else {
        let at = chunk.from;
        for (const t of tokens) {
          if (t.to <= chunk.from) continue;
          if (t.from >= chunk.to) break;
          const from = Math.max(t.from, chunk.from);
          const to = Math.min(t.to, chunk.to);
          if (from > at) l.add(expanded.slice(at, from), fg);
          const run = l.add(expanded.slice(from, to), TOKEN_COLORS.get(t.type) ?? fg);
          if (t.type === "comment") run.italic = true;
          at = to;
        }
        if (at < chunk.to) l.add(expanded.slice(at, chunk.to), fg);
      }
      l.bg = palette.codeBg;
      if (c > 0) {
        l.wrapped = true;
        l.joint = "";
      }
      out.push(l);
    }
    first = false;
  }
};

/**
 * Starts the first line drawn from `from` on with `lead` in place of `indent`, for a block drawn
 * line by line rather than wrapped (a fence, a rule, a table).
 */
const relead = (out: Line[], from: number, indent: Run[], lead: Run[]): void => {
  if (lead === indent || out.length <= from) return;
  out[from].runs = lead.concat(out[from].runs.slice(indent.length));
};

const renderList = (list: List, width: number, indent: Run[], lead: Run[], fg: string, out: Line[]): void => {
  let number = list.start;
  let first = true;
  for (const item of list.items) {
    let marker = list.ordered ? String(number) + ". " : "• ";
    if (item.task) marker += item.checked ? "[x] " : "[ ] ";
    const itemLead = (first ? lead : indent).concat([new Run(marker, palette.dim)]);
    const at = out.length;
    renderBlocks(item.blocks, width, indent.concat(spaces(marker.length)), itemLead, fg, out);
    if (out.length === at) {
      const l = new Line();
      for (const r of itemLead) l.runs.push(r);
      out.push(l);
    }
    first = false;
    number++;
  }
};

/** One block: its first line starts with `lead`, the others with `indent`. */
const renderBlock = (block: Block, width: number, indent: Run[], lead: Run[], fg: string, out: Line[]): void => {
  const at = out.length;
  if (block instanceof Heading) {
    const runs: Run[] = [];
    addInline(runs, block.children, palette.link, true, false, false, false);
    for (const l of wrap(runs, width, lead, indent, "")) out.push(l);
  } else if (block instanceof Paragraph) {
    const runs: Run[] = [];
    addInline(runs, block.children, fg, false, false, false, false);
    for (const l of wrap(runs, width, lead, indent, "")) out.push(l);
  } else if (block instanceof Code) {
    renderCode(block, width, lead, indent, fg, out);
  } else if (block instanceof Rule) {
    const l = new Line();
    for (const r of indent) l.runs.push(r);
    l.runs.push(new Run("─".repeat(Math.max(1, Math.min(width - 2, 60))), palette.dim));
    out.push(l);
    relead(out, at, indent, lead);
  } else if (block instanceof Table) {
    for (const l of renderTable(block, width, indent, (cell: string, bold: boolean) => inline(cell, fg, bold))) out.push(l);
    relead(out, at, indent, lead);
  } else if (block instanceof Quote) {
    const bar = new Run("│ ", palette.dim);
    renderBlocks(block.blocks, width, indent.concat([bar]), lead.concat([bar]), palette.dim, out);
  } else if (block instanceof List) {
    renderList(block, width, indent, lead, fg, out);
  } else if (block instanceof Footnotes) {
    const rule = new Line();
    for (const r of indent) rule.runs.push(r);
    rule.runs.push(new Run("─".repeat(Math.max(1, Math.min(width - 2, 60))), palette.dim));
    out.push(rule);
    let first = true;
    for (const item of block.items) {
      const marker = item.number + ". ";
      const itemLead = (first ? lead : indent).concat([new Run(marker, palette.dim)]);
      const atItem = out.length;
      renderBlocks(item.blocks, width, indent.concat(spaces(marker.length)), itemLead, fg, out);
      if (out.length === atItem) {
        const l = new Line();
        for (const r of itemLead) l.runs.push(r);
        out.push(l);
      }
      first = false;
    }
    relead(out, at, indent, lead);
  } else if (block instanceof Html) {
    let first = true;
    for (const source of block.text.split("\n")) {
      for (const l of wrap([new Run(source, fg)], width, first ? lead : indent, indent, "")) out.push(l);
      first = false;
    }
  }
};

/** Blocks in order, a blank line where the source had one; the first block's first line starts with `lead`. */
const renderBlocks = (blocks: Block[], width: number, indent: Run[], lead: Run[], fg: string, out: Line[]): void => {
  let first = true;
  for (const block of blocks) {
    if (!first && block.blankBefore) {
      const l = new Line();
      for (const r of indent) l.runs.push(r);
      out.push(l);
    }
    renderBlock(block, width, indent, first ? lead : indent, fg, out);
    first = false;
  }
};

/**
 * `text` as lines `width` cells wide, every line starting with `indent` (runs, usually spaces or
 * a nesting bar), in `fg`; `first` (a label) goes before the first line's indent.
 */
export const renderMarkdown = (text: string, width: number, indent: Run[], fg: string, first: Run[] = []): Line[] => {
  const out: Line[] = [];
  // The label goes before the first line's indent, inside the width when that line wraps.
  renderBlocks(parse(text), width, indent, first.length > 0 ? first.concat(indent) : indent, fg, out);
  return out;
};
