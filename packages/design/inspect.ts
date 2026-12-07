/// <reference lib="dom" />
/**
 * @file Opening a canvas's boards in headless Chromium and reading the facts the checker needs:
 * the board selection and the Chromium resolution are `render.ts`'s, and the collector runs in the
 * page and answers plain serialisable data.
 */
import { pathToFileURL } from "node:url";
import { canvasDir, readCanvasIndex } from "./canvas.ts";
import { chromiumFrom, planRenders } from "./render.ts";
import type { BoardFacts, ElementFacts } from "./check.ts";
import type { RenderPlan } from "./types.ts";

interface InspectPage {
  goto(url: string, options?: { waitUntil?: string }): Promise<unknown>;
  waitForTimeout(ms: number): Promise<void>;
  evaluate<T>(fn: () => T): Promise<T>;
  close(): Promise<void>;
}

interface InspectBrowser {
  newPage(options?: { viewport?: { width: number; height: number } }): Promise<InspectPage>;
  close(): Promise<void>;
}

const collectFacts = (): ElementFacts[] => {
  interface Channels {
    r: number;
    g: number;
    b: number;
    a: number;
  }

  const parseRgba = (value: string): Channels | null => {
    const match = /^rgba?\(([^)]+)\)$/.exec(value.trim());
    if (!match) return null;
    const parts = (match[1] ?? "").split(",").map((part) => part.trim());
    const channel = (index: number): number => Number(parts[index] ?? "0");
    const r = channel(0);
    const g = channel(1);
    const b = channel(2);
    const a = parts.length > 3 ? channel(3) : 1;
    if ([r, g, b, a].some((n) => !Number.isFinite(n))) return null;
    return { r, g, b, a };
  };

  const over = (top: Channels, bottom: Channels): Channels => {
    const a = top.a + bottom.a * (1 - top.a);
    if (a === 0) return { r: 0, g: 0, b: 0, a: 0 };
    const mix = (front: number, back: number): number => (front * top.a + back * bottom.a * (1 - top.a)) / a;
    return { r: mix(top.r, bottom.r), g: mix(top.g, bottom.g), b: mix(top.b, bottom.b), a };
  };

  const selectorOf = (element: Element): string => {
    const parts: string[] = [];
    let node: Element | null = element;
    while (node && node.nodeType === 1 && parts.length < 4) {
      const tag = node.tagName.toLowerCase();
      if (node.id) {
        parts.unshift(`${tag}#${node.id}`);
        break;
      }
      const className = typeof node.className === "string" ? node.className.trim().split(/\s+/)[0] : "";
      let index = 1;
      let sibling = node.previousElementSibling;
      while (sibling) {
        if (sibling.tagName === node.tagName) index += 1;
        sibling = sibling.previousElementSibling;
      }
      parts.unshift(`${tag}${className ? `.${className}` : ""}${index > 1 ? `:nth-of-type(${index})` : ""}`);
      node = node.parentElement;
    }
    return parts.join(" > ");
  };

  const directText = (element: Element): string => {
    let text = "";
    for (const child of Array.from(element.childNodes)) {
      if (child.nodeType === 3) text += child.nodeValue ?? "";
    }
    return text.replace(/\s+/g, " ").trim().slice(0, 200);
  };

  const nextInOrder = (element: Element): Element | null => {
    if (element.nextElementSibling) return element.nextElementSibling;
    let parent = element.parentElement;
    while (parent) {
      if (parent.nextElementSibling) return parent.nextElementSibling;
      parent = parent.parentElement;
    }
    return null;
  };

  const facts: ElementFacts[] = [];
  for (const element of Array.from(document.body.querySelectorAll("*"))) {
    if (element.getClientRects().length === 0) continue;
    const style = getComputedStyle(element);
    if (style.display === "none" || style.visibility === "hidden") continue;
    const box = element.getBoundingClientRect();
    const tag = element.tagName.toLowerCase();
    const role = element.getAttribute("role") ?? "";

    const chain: Element[] = [];
    let node: Element | null = element;
    while (node) {
      chain.push(node);
      node = node.parentElement;
    }
    let backgroundUnknown = false;
    let accumulated: Channels = { r: 0, g: 0, b: 0, a: 0 };
    for (const nodeUp of chain) {
      const nodeStyle = getComputedStyle(nodeUp);
      if (nodeStyle.backgroundImage !== "none" && accumulated.a < 1) {
        backgroundUnknown = true;
        break;
      }
      const colour = parseRgba(nodeStyle.backgroundColor);
      if (colour) accumulated = over(accumulated, colour);
      if (accumulated.a >= 1) break;
    }
    if (!backgroundUnknown && accumulated.a < 1) accumulated = over(accumulated, { r: 255, g: 255, b: 255, a: 1 });
    const background = backgroundUnknown
      ? null
      : `rgb(${Math.round(accumulated.r)}, ${Math.round(accumulated.g)}, ${Math.round(accumulated.b)})`;

    const borderWidth = ["borderTopWidth", "borderRightWidth", "borderBottomWidth", "borderLeftWidth"].map(
      (name) => Number.parseFloat(style.getPropertyValue(name)) || 0,
    );
    const borderStyle = ["borderTopStyle", "borderRightStyle", "borderBottomStyle", "borderLeftStyle"].some((name) => {
      const value = style.getPropertyValue(name);
      return value !== "none" && value !== "hidden";
    });
    const radius = ["borderTopLeftRadius", "borderTopRightRadius", "borderBottomLeftRadius", "borderBottomRightRadius"].some(
      (name) => Number.parseFloat(style.getPropertyValue(name)) > 0,
    );
    const fontWeight = Number(style.fontWeight);
    const fontSize = Number.parseFloat(style.fontSize) || 0;
    const letterSpacing = style.letterSpacing === "normal" ? 0 : Number.parseFloat(style.letterSpacing) || 0;
    const next = nextInOrder(element);
    const nextHeading = next !== null && (/^h[1-6]$/.test(next.tagName.toLowerCase()) || next.getAttribute("role") === "heading");

    let depth = 0;
    for (let parent = element.parentElement; parent; parent = parent.parentElement) depth += 1;

    facts.push({
      tag,
      selector: selectorOf(element),
      text: directText(element),
      color: style.color,
      background,
      fontSize,
      fontWeight: Number.isFinite(fontWeight) ? fontWeight : style.fontWeight === "bold" ? 700 : 400,
      textTransform: style.textTransform,
      letterSpacing,
      lineLength: tag === "p" && box.width > 0 && fontSize > 0 ? box.width / (fontSize * 0.5) : null,
      box: { x: box.x, y: box.y, width: box.width, height: box.height },
      interactive: element.matches("a, button, input, select, textarea, [role=button], [tabindex]:not([tabindex=\"-1\"])"),
      inParagraph: element.closest("p") !== null,
      inButtonOrLink: element.closest("a, button, [role=button]") !== null,
      inHeading: element.closest("h1, h2, h3, h4, h5, h6, [role=heading]") !== null || role === "heading",
      isHeading: /^h[1-6]$/.test(tag) || role === "heading",
      followedByHeading: nextHeading,
      disabled: (element as HTMLInputElement).disabled === true || element.getAttribute("aria-disabled") === "true",
      backgroundClip: style.backgroundClip,
      gradient: /gradient/i.test(style.backgroundImage),
      transitionProperty: style.transitionProperty,
      transitionDuration: style.transitionDuration,
      hasBorder: borderStyle && borderWidth.some((width) => width > 0),
      hasShadow: style.boxShadow !== "none",
      hasRadius: radius,
      depth,
    });
  }
  return facts;
};

/**
 * Open every planned board in headless Chromium at its own size and read the facts the checker uses.
 *
 * @param plan The boards and their source files.
 * @returns One record of facts per board, in plan order.
 */
export const inspectPlan = async (plan: RenderPlan): Promise<BoardFacts[]> => {
  if (plan.boards.length === 0) return [];
  const chromium = await chromiumFrom(plan.projectDir);
  const browser = (await chromium.launch()) as unknown as InspectBrowser;
  try {
    const boards: BoardFacts[] = [];
    for (const board of plan.boards) {
      const page = await browser.newPage({ viewport: { width: board.width, height: board.height } });
      try {
        await page.goto(pathToFileURL(board.source).href, { waitUntil: "load" });
        await page.waitForTimeout(100);
        const elements = await page.evaluate(collectFacts);
        boards.push({ board: board.name, width: board.width, height: board.height, elements });
      } finally {
        await page.close();
      }
    }
    return boards;
  } finally {
    await browser.close();
  }
};

/**
 * Inspect a canvas's boards, or the ones named, reusing `planRenders` for the selection.
 *
 * @param projectDir The project folder.
 * @param canvas The canvas name.
 * @param only Board names (without `.dc.html`) or files; every board when empty.
 * @returns One record of facts per board.
 */
export const inspectCanvas = async (projectDir: string, canvas: string, only: readonly string[] = []): Promise<BoardFacts[]> => {
  const source = readCanvasIndex(canvasDir(projectDir, canvas));
  if (!source) throw new Error(`design/${canvas} has no canvas.json; run light design:build ${canvas}`);
  return await inspectPlan(planRenders(projectDir, canvas, source.index, only, source.base));
};
