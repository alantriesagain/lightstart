/**
 * @file Markdown as terminal lines over one parser (`@lightstart/markdown`). Each source line is
 * rendered on its own (a soft break starts a new line, as Claude writes one paragraph per line):
 * headings bold and colored, list items with a bullet and a hanging indent, quotes behind a bar,
 * fenced code on a tinted background wrapped onto continuation rows, tables in columns (table.ts),
 * rules as a line; inline code, bold, italic, underline, links, images, wiki links and raw HTML
 * styled, with `<u>` and `<ins>` drawing underlined. Raw HTML stays text otherwise.
 *
 * Each line also carries what a copy needs: runs mark their Markdown styles, decoration runs carry
 * their Markdown source, and code blocks, tables, rules and images carry a shared `LineBlock`.
 *
 * A label goes as it is on a first line that is not a wrapped paragraph (a fence, a rule).
 */
import { palette } from "@lightstart/tui/palette.ts";
import { Line, LineBlock, LineImage, Run } from "@lightstart/light/native/tui/lines.ts";
import type { ImageGraphic } from "@lightstart/light/native/tui/graphics.ts";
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
  safeUrl,
} from "@lightstart/markdown";
import type { Block, Inline } from "@lightstart/markdown";
import { Table, renderTable } from "./table.ts";

/** A file and a line in it (`foo.ts:12`, `foo.ts:12:3`), which reads as a scheme and is none. */
const FILE_LINE = /^[^:]+:\d+(?::\d+)?$/;

/** The href a link's runs carry: one `safeUrl` allows or a file at a line, else "". */
const targetOf = (href: string): string => (safeUrl(href) || FILE_LINE.test(href) ? href : "");

/** What to draw for one image in Markdown: placeholder text (with an optional link-colored substring) or ready pixels. */
export class ImageDraw {
  text = "";
  link = "";
  pixels: Int32Array | null = null;
  width = 0;
  height = 0;
  graphic: ImageGraphic | null = null;

  static textOf(text: string, link = ""): ImageDraw {
    const d = new ImageDraw();
    d.text = text;
    d.link = link;
    return d;
  }

  static ready(pixels: Int32Array, width: number, height: number, graphic: ImageGraphic | null = null): ImageDraw {
    const d = new ImageDraw();
    d.pixels = pixels;
    d.width = width;
    d.height = height;
    d.graphic = graphic;
    return d;
  }
}

/** Where Markdown asks the app what an image draws: a placeholder text or ready pixels. */
export abstract class ImageSource {
  abstract image(src: string, alt: string, maxCols: number, maxRows: number): ImageDraw;
}

/** Whether Markdown sends `src` to the image source: a local path or an http/https address; data:, file: and other schemes stay alt text. */
const imageAllowed = (src: string): boolean => {
  if (src.length === 0 || src.startsWith("//")) return false;
  const m = /^[a-zA-Z][a-zA-Z0-9+.-]*:/.exec(src);
  return m === null || /^https?:$/i.test(m[0]);
};

/** The Markdown inline styles and state while one line's inlines are drawn. */
class Style {
  fg = "";
  heading = false;
  baseBold = false;
  strong = false;
  em = false;
  struck = false;
  under = false;
  linked = false;
  extraDim = false;
  href = "";
}

const styled = (s: Style, change: (c: Style) => void): Style => {
  const c = new Style();
  c.fg = s.fg;
  c.heading = s.heading;
  c.baseBold = s.baseBold;
  c.strong = s.strong;
  c.em = s.em;
  c.struck = s.struck;
  c.under = s.under;
  c.linked = s.linked;
  c.extraDim = s.extraDim;
  c.href = s.href;
  change(c);
  return c;
};

const colorOf = (s: Style, code: boolean): string => {
  if (code) return palette.code;
  if (s.linked) return palette.link;
  if (s.heading) return s.fg;
  if (s.strong || s.baseBold) return palette.strong;
  if (s.em) return palette.em;
  if (s.under) return palette.underline;
  return s.fg;
};

const makeRun = (text: string, s: Style, code = false): Run => {
  const r = new Run(text, colorOf(s, code));
  r.bold = s.baseBold || s.strong;
  r.italic = s.em;
  r.underline = !code && (s.linked || s.under);
  r.dim = s.struck || s.extraDim;
  r.href = s.href;
  r.marks = (s.strong ? "b" : "") + (s.em ? "i" : "") + (s.struck ? "s" : "") + (s.under ? "u" : "") + (code ? "c" : "");
  return r;
};

class ImageRef {
  readonly src: string;
  readonly alt: string;
  readonly href: string;

  constructor(src: string, alt: string, href: string) {
    this.src = src;
    this.alt = alt;
    this.href = href;
  }
}

/** The tag an InlineHtml node names when it is a bare `<u>`, `<ins>` or their closing tag; else "". */
const underlineTag = (node: Inline, close: boolean): string => {
  if (!(node instanceof InlineHtml)) return "";
  const m = close ? /^<\/(u|ins)>$/i.exec(node.text) : /^<(u|ins)>$/i.exec(node.text);
  return m !== null ? m[1].toLowerCase() : "";
};

/** The matching closing `</u>` or `</ins>` for an opening tag at `start` among its siblings, or -1. */
const underlineClose = (nodes: Inline[], start: number, tag: string): number => {
  let depth = 1;
  for (let i = start + 1; i < nodes.length; i++) {
    const open = underlineTag(nodes[i], false);
    if (open === tag) depth++;
    const close = underlineTag(nodes[i], true);
    if (close === tag) {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
};

const addInline = (out: Run[], nodes: Inline[], base: Style, refs: ImageRef[] | null = null): void => {
  for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i];
    if (node instanceof Strong) addInline(out, node.children, styled(base, (c) => { c.strong = true; }), refs);
    else if (node instanceof Em) addInline(out, node.children, styled(base, (c) => { c.em = true; }), refs);
    else if (node instanceof Del) addInline(out, node.children, styled(base, (c) => { c.struck = true; }), refs);
    else if (node instanceof Text) out.push(makeRun(node.text, base));
    else if (node instanceof CodeSpan) out.push(makeRun(node.text, base, true));
    else if (node instanceof Link) addInline(out, node.children, styled(base, (c) => { c.linked = true; c.href = targetOf(node.href); }), refs);
    else if (node instanceof Image) {
      if (refs !== null && imageAllowed(node.href)) refs.push(new ImageRef(node.href, node.alt, base.href));
      else {
        const r = makeRun(node.alt, base);
        r.target = imageAllowed(node.href) ? node.href : "";
        out.push(r);
      }
    }
    else if (node instanceof WikiLink) out.push(makeRun(node.display, base));
    else if (node instanceof FootnoteRef) {
      const r = makeRun("[" + node.number + "]", styled(base, (c) => { c.extraDim = true; }), false);
      r.fg = palette.dim;
      r.dim = true;
      out.push(r);
    }
    else if (node instanceof InlineHtml) {
      const tag = underlineTag(node, false);
      if (tag.length > 0) {
        const close = underlineClose(nodes, i, tag);
        if (close >= 0) {
          addInline(out, nodes.slice(i + 1, close), styled(base, (c) => { c.under = true; }), refs);
          i = close;
          continue;
        }
      }
      out.push(makeRun(node.text, base));
    }
    else if (node instanceof HardBreak) out.push(makeRun("\n", base));
    else if (node instanceof SoftBreak) out.push(makeRun("\n", base));
  }
};

/** Inline styles over one line of text, as runs on top of `fg`; `bold` is the base weight (a table header), not a Markdown strong. */
export const inline = (text: string, fg: string, bold: boolean): Run[] => {
  const out: Run[] = [];
  const s = new Style();
  s.fg = fg;
  s.baseBold = bold;
  addInline(out, parseInline(text), s);
  return out;
};

const spaces = (n: number): Run[] => {
  if (n <= 0) return [];
  const r = new Run(" ".repeat(n), "");
  r.source = r.text;
  return [r];
};

const prefixWidth = (runs: Run[]): number => {
  let w = 0;
  for (const r of runs) w += stringWidth(r.text);
  return w;
};

const hasWords = (runs: Run[]): boolean => {
  for (const r of runs) if (r.text.trim().length > 0) return true;
  return false;
};

const imageMarkdown = (ref: ImageRef): string => {
  const img = "![" + ref.alt + "](" + ref.src + ")";
  return ref.href.length > 0 ? "[" + img + "](" + ref.href + ")" : img;
};

const placeImageText = (l: Line, draw: ImageDraw, ref: ImageRef): void => {
  const text = draw.text.length > 0 ? draw.text : "[image: " + ref.alt + "]";
  const at = draw.link.length > 0 ? text.indexOf(draw.link) : -1;
  const add = (part: string, link: boolean): void => {
    if (part.length === 0) return;
    const r = new Run(part, link ? palette.link : palette.dim);
    r.dim = true;
    r.href = ref.href;
    r.target = ref.src;
    l.runs.push(r);
  };
  if (at >= 0) {
    add(text.slice(0, at), false);
    add(draw.link, true);
    add(text.slice(at + draw.link.length), false);
  } else add(text, false);
};

const imageLines = (ref: ImageRef, draw: ImageDraw, prefix: Run[], rest: Run[], width: number, out: Line[]): void => {
  let available = width - prefixWidth(prefix);
  if (available < 1) available = 1;
  const block = new LineBlock("whole", imageMarkdown(ref), []);
  if (draw.pixels !== null && draw.width > 0 && draw.height > 0) {
    const cols = draw.width < available ? draw.width : available;
    let rows = Math.ceil(draw.height / 2);
    if (rows > 20) rows = 20;
    if (rows < 1) rows = 1;
    for (let r = 0; r < rows; r++) {
      const l = new Line();
      const p = r === 0 ? prefix : rest;
      l.decor = p.length;
      for (const run of p) l.runs.push(run.restyle(run.text));
      l.image = new LineImage(draw.pixels, draw.width, draw.height, r, ref.src, ref.href, cols, draw.graphic);
      l.block = block;
      out.push(l);
    }
    return;
  }
  const l = new Line();
  l.decor = prefix.length;
  for (const run of prefix) l.runs.push(run.restyle(run.text));
  placeImageText(l, draw, ref);
  l.block = block;
  out.push(l);
};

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

const renderCode = (block: Code, width: number, lead: Run[], indent: Run[], fg: string, out: Line[]): void => {
  const language = languageForFence(block.info);
  const state = new HlState();
  if (block.text.length === 0) return;
  const lineBlock = new LineBlock("code", block.info, block.text.split("\n"));
  const addCode = (l: Line, text: string, color: string): Run => {
    const r = l.add(text, color);
    r.marks = "c";
    return r;
  };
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
      if (language.length === 0) addCode(l, chunk.text, fg);
      else {
        let at = chunk.from;
        for (const t of tokens) {
          if (t.to <= chunk.from) continue;
          if (t.from >= chunk.to) break;
          const from = Math.max(t.from, chunk.from);
          const to = Math.min(t.to, chunk.to);
          if (from > at) addCode(l, expanded.slice(at, from), fg);
          const run = addCode(l, expanded.slice(from, to), TOKEN_COLORS.get(t.type) ?? fg);
          if (t.type === "comment") run.italic = true;
          at = to;
        }
        if (at < chunk.to) addCode(l, expanded.slice(at, chunk.to), fg);
      }
      l.bg = palette.codeBg;
      l.block = lineBlock;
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

const renderList = (list: List, width: number, indent: Run[], lead: Run[], fg: string, out: Line[], images: ImageSource | null): void => {
  let number = list.start;
  let first = true;
  for (const item of list.items) {
    let marker = list.ordered ? String(number) + ". " : "• ";
    let markerSource = list.ordered ? String(number) + ". " : "- ";
    if (item.task) {
      const check = item.checked ? "[x] " : "[ ] ";
      marker += check;
      markerSource += check;
    }
    const markerRun = new Run(marker, palette.dim);
    markerRun.source = markerSource;
    const itemLead = (first ? lead : indent).concat([markerRun]);
    const at = out.length;
    renderBlocks(item.blocks, width, indent.concat(spaces(marker.length)), itemLead, fg, out, images);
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
const renderBlock = (block: Block, width: number, indent: Run[], lead: Run[], fg: string, out: Line[], images: ImageSource | null): void => {
  const at = out.length;
  if (block instanceof Heading) {
    const runs: Run[] = [];
    const color = palette.headingOf(block.level);
    const hs = new Style();
    hs.fg = color;
    hs.heading = true;
    hs.baseBold = true;
    addInline(runs, block.children, hs);
    const mark = new Run("", color);
    mark.source = "#".repeat(block.level) + " ";
    for (const l of wrap(runs, width, lead.concat([mark]), indent, "")) out.push(l);
  } else if (block instanceof Paragraph) {
    const runs: Run[] = [];
    const refs: ImageRef[] = [];
    const ps = new Style();
    ps.fg = fg;
    addInline(runs, block.children, ps, images !== null ? refs : null);
    const words = hasWords(runs);
    if (words || refs.length === 0) for (const l of wrap(runs, width, lead, indent, "")) out.push(l);
    if (images !== null && refs.length > 0) {
      let first = !words;
      for (const ref of refs) {
        const prefix = first ? lead : indent;
        let available = width - prefixWidth(prefix);
        if (available < 1) available = 1;
        const draw = images.image(ref.src, ref.alt, available, 20);
        imageLines(ref, draw, prefix, indent, width, out);
        first = false;
      }
    }
  } else if (block instanceof Code) {
    renderCode(block, width, lead, indent, fg, out);
  } else if (block instanceof Rule) {
    const l = new Line();
    for (const r of indent) l.runs.push(r);
    l.runs.push(new Run("─".repeat(Math.max(1, Math.min(width - 2, 60))), palette.dim));
    l.block = new LineBlock("whole", "---", []);
    out.push(l);
    relead(out, at, indent, lead);
  } else if (block instanceof Table) {
    for (const l of renderTable(block, width, indent, (cell: string, bold: boolean) => inline(cell, fg, bold))) out.push(l);
    relead(out, at, indent, lead);
  } else if (block instanceof Quote) {
    const bar = new Run("│ ", palette.dim);
    bar.source = "> ";
    renderBlocks(block.blocks, width, indent.concat([bar]), lead.concat([bar]), palette.dim, out, images);
  } else if (block instanceof List) {
    renderList(block, width, indent, lead, fg, out, images);
  } else if (block instanceof Footnotes) {
    const rule = new Line();
    for (const r of indent) rule.runs.push(r);
    rule.runs.push(new Run("─".repeat(Math.max(1, Math.min(width - 2, 60))), palette.dim));
    rule.block = new LineBlock("whole", "---", []);
    out.push(rule);
    let first = true;
    for (const item of block.items) {
      const marker = item.number + ". ";
      const markerRun = new Run(marker, palette.dim);
      markerRun.source = marker;
      const itemLead = (first ? lead : indent).concat([markerRun]);
      const atItem = out.length;
      renderBlocks(item.blocks, width, indent.concat(spaces(marker.length)), itemLead, fg, out, images);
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
const renderBlocks = (blocks: Block[], width: number, indent: Run[], lead: Run[], fg: string, out: Line[], images: ImageSource | null): void => {
  let first = true;
  for (const block of blocks) {
    if (!first && block.blankBefore) {
      const l = new Line();
      for (const r of indent) l.runs.push(r);
      out.push(l);
    }
    renderBlock(block, width, indent, first ? lead : indent, fg, out, images);
    first = false;
  }
};

/**
 * `text` as lines `width` cells wide, every line starting with `indent` (runs, usually spaces or
 * a nesting bar), in `fg`; `first` (a label) goes before the first line's indent.
 */
export const renderMarkdown = (text: string, width: number, indent: Run[], fg: string, first: Run[] = [], images: ImageSource | null = null): Line[] => {
  const out: Line[] = [];
  // The label goes before the first line's indent, inside the width when that line wraps.
  renderBlocks(parse(text), width, indent, first.length > 0 ? first.concat(indent) : indent, fg, out, images);
  return out;
};
