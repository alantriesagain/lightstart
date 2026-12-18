/**
 * @file The explorer's DOM helpers: element creation from a tag, attributes and children, and
 * Markdown notes drawn as elements through `@lightstart/markdown`, text only, never raw HTML.
 */
import {
  type Block,
  type Inline,
  Code,
  CodeSpan,
  Del,
  Em,
  HardBreak,
  Heading,
  Link,
  List,
  Paragraph,
  Quote,
  SoftBreak,
  Strong,
  Text,
  parse,
} from "@lightstart/markdown";

/** What `h` takes as a child: a node, text, nothing, or a list of those. */
export type Child = Node | string | number | null | undefined | false | Child[];

/** Attributes and listeners for `h`: `on<event>` keys take a listener, the rest are set as attributes. */
export type Attrs = Record<string, string | number | boolean | null | undefined | ((event: Event) => void)>;

/**
 * Make an element.
 *
 * @param tag The tag, with optional `.class` suffixes (`div.card.planned`).
 * @param attrs Attributes; `on<event>` keys add listeners; false, null and undefined are left out.
 * @param children Its children, flattened; text becomes text nodes.
 * @returns The element.
 */
export const h = <K extends keyof HTMLElementTagNameMap>(tag: K | `${K}.${string}`, attrs: Attrs = {}, ...children: Child[]): HTMLElementTagNameMap[K] => {
  const [name, ...classes] = tag.split(".");
  const element = document.createElement(name as K);
  if (classes.length) element.className = classes.join(" ");
  for (const [key, value] of Object.entries(attrs)) {
    if (value === false || value === null || value === undefined) continue;
    if (typeof value === "function") element.addEventListener(key.slice(2), value);
    else if (key === "class") element.className = [element.className, String(value)].filter(Boolean).join(" ");
    else element.setAttribute(key, value === true ? "" : String(value));
  }
  append(element, children);
  return element;
};

/** Append children, flattening lists and skipping empty ones. */
export const append = (parent: Node, children: Child[]): void => {
  for (const child of children) {
    if (child === null || child === undefined || child === false) continue;
    if (Array.isArray(child)) append(parent, child);
    else parent.appendChild(typeof child === "string" || typeof child === "number" ? document.createTextNode(String(child)) : child);
  }
};

/** Replace an element's children. */
export const replace = (parent: Element, ...children: Child[]): void => {
  parent.replaceChildren();
  append(parent, children);
};

const safeHref = (href: string): string | null => (/^(https?:|mailto:|#|\.{0,2}\/)/i.test(href) ? href : null);

const inline = (nodes: Inline[]): Child[] =>
  nodes.map((node): Child => {
    if (node instanceof Text) return node.text;
    if (node instanceof Strong) return h("strong", {}, inline(node.children));
    if (node instanceof Em) return h("em", {}, inline(node.children));
    if (node instanceof Del) return h("del", {}, inline(node.children));
    if (node instanceof CodeSpan) return h("code", {}, node.text);
    if (node instanceof Link) {
      const href = safeHref(node.href);
      return href ? h("a", { href, target: "_blank", rel: "noopener" }, inline(node.children)) : inline(node.children);
    }
    if (node instanceof SoftBreak) return " ";
    if (node instanceof HardBreak) return h("br");
    const text = (node as { text?: unknown }).text;
    return typeof text === "string" ? text : null;
  });

const blocks = (items: Block[]): Child[] =>
  items.map((block): Child => {
    if (block instanceof Paragraph) return h("p", {}, inline(block.children));
    if (block instanceof Heading) return h("h4", {}, inline(block.children));
    if (block instanceof Code) return h("pre", {}, h("code", {}, block.text));
    if (block instanceof Quote) return h("blockquote", {}, blocks(block.blocks));
    if (block instanceof List) {
      return h(block.ordered ? "ol" : "ul", {}, block.items.map((item) => h("li", {}, blocks(item.blocks))));
    }
    const text = (block as { text?: unknown }).text;
    return typeof text === "string" ? h("p", {}, text) : null;
  });

/**
 * Markdown drawn as elements: paragraphs, headings, lists, quotes, code and inline emphasis,
 * links limited to web, mail and relative addresses, raw HTML shown as text.
 *
 * @param text The Markdown.
 * @returns The elements in a `div.md`.
 */
export const markdown = (text: string): HTMLElement => h("div.md", {}, blocks(parse(text)));
