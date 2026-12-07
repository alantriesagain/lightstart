/**
 * @file The design checks: the facts a board's rendered elements carry and the pure step that
 * turns them into findings. `checkBoard` never touches a browser or the disk, so a test checks the
 * rules against fixtures.
 */
import { composite, contrastRatio, parseColor, readable } from "./contrast.ts";

/** An element's place and size in CSS pixels. */
export type ElementBox = {
  x: number;
  y: number;
  width: number;
  height: number;
};

/** The facts the in-page collector reads from one rendered element. */
export type ElementFacts = {
  tag: string;
  selector: string;
  text: string;
  color: string;
  background: string | null;
  fontSize: number;
  fontWeight: number;
  textTransform: string;
  letterSpacing: number;
  lineLength: number | null;
  box: ElementBox;
  interactive: boolean;
  inParagraph: boolean;
  inButtonOrLink: boolean;
  inHeading: boolean;
  isHeading: boolean;
  followedByHeading: boolean;
  disabled: boolean;
  backgroundClip: string;
  gradient: boolean;
  transitionProperty: string;
  transitionDuration: string;
  hasBorder: boolean;
  hasShadow: boolean;
  hasRadius: boolean;
  depth: number;
};

/** One board's rendered facts. */
export type BoardFacts = {
  board: string;
  width: number;
  height: number;
  elements: ElementFacts[];
};

/** How much a finding matters: an error fails the command, a warning only reports. */
export type Severity = "error" | "warning";

/** A rule's name. */
export type Rule =
  | "contrast"
  | "gradient-text"
  | "emoji-icon"
  | "transition-all"
  | "target-size"
  | "contrast-unknown"
  | "eyebrow"
  | "nested-card"
  | "small-text"
  | "measure"
  | "input-zoom";

/** Every rule the checker knows, with its severity. */
export const RULES: Record<Rule, Severity> = {
  contrast: "error",
  "gradient-text": "error",
  "emoji-icon": "error",
  "transition-all": "error",
  "target-size": "error",
  "contrast-unknown": "warning",
  eyebrow: "warning",
  "nested-card": "warning",
  "small-text": "warning",
  measure: "warning",
  "input-zoom": "warning",
};

/** One problem the checker reports about an element. */
export type Finding = {
  rule: Rule;
  severity: Severity;
  board: string;
  selector: string;
  message: string;
};

const EMOJI_EDGES = /[\s\uFE0F\u200D\u20E3\u{1F3FB}-\u{1F3FF}\u{E0020}-\u{E007F}]/gu;

const isEmojiOnly = (text: string): boolean => {
  const trimmed = text.trim();
  if (!trimmed) return false;
  const stripped = trimmed.replace(EMOJI_EDGES, "").replace(/\p{Extended_Pictographic}/gu, "");
  return stripped === "" && /\p{Extended_Pictographic}/u.test(trimmed);
};

const isAllCapsWords = (text: string): boolean => {
  const words = text.trim().split(/\s+/).filter((word) => /\p{L}/u.test(word));
  if (words.length < 2) return false;
  const letters = text.replace(/[^\p{L}]/gu, "");
  return letters.length > 0 && letters === letters.toUpperCase() && letters !== letters.toLowerCase();
};

const isLargeText = (element: ElementFacts): boolean =>
  element.fontSize >= 24 || (element.fontSize >= 18.66 && element.fontWeight >= 700);

const hasNonZeroDuration = (value: string): boolean =>
  value
    .split(",")
    .map((token) => token.trim().toLowerCase())
    .some((token) => {
      const ms = /^([0-9.]+)ms$/.exec(token);
      if (ms) return Number(ms[1]) > 0;
      const s = /^([0-9.]+)s$/.exec(token);
      return s ? Number(s[1]) > 0 : Number(token) > 0;
    });

const transitionsAll = (property: string, duration: string): boolean =>
  property
    .split(",")
    .map((token) => token.trim().toLowerCase())
    .includes("all") && hasNonZeroDuration(duration);

const isUndersized = (element: ElementFacts): boolean =>
  element.interactive && !element.disabled && !(element.tag === "a" && element.inParagraph) && (element.box.width < 24 || element.box.height < 24);

const centre = (box: ElementBox): { x: number; y: number } => ({ x: box.x + box.width / 2, y: box.y + box.height / 2 });

const distanceToBox = (point: { x: number; y: number }, box: ElementBox): number => {
  const dx = Math.max(box.x - point.x, 0, point.x - (box.x + box.width));
  const dy = Math.max(box.y - point.y, 0, point.y - (box.y + box.height));
  return Math.hypot(dx, dy);
};

const crowded = (element: ElementFacts, targets: readonly ElementFacts[]): boolean => {
  const here = centre(element.box);
  return targets.some((other) => {
    if (other === element) return false;
    if (distanceToBox(here, other.box) < 12) return true;
    if (!isUndersized(other)) return false;
    const there = centre(other.box);
    return Math.hypot(here.x - there.x, here.y - there.y) < 24;
  });
};

const isCard = (element: ElementFacts): boolean =>
  (element.hasBorder || element.hasShadow) && element.hasRadius && element.box.width > 120 && element.box.height > 80;

/**
 * Check one board's facts, answering every design problem it shows.
 *
 * @param board The board's facts.
 * @returns The findings, in document order.
 */
export const checkBoard = (board: BoardFacts): Finding[] => {
  const findings: Finding[] = [];
  const report = (rule: Rule, element: ElementFacts, message: string): void => {
    findings.push({ rule, severity: RULES[rule], board: board.board, selector: element.selector, message });
  };

  const targets = board.elements.filter((element) => element.interactive && !element.disabled);
  let unknownContrast = 0;
  const cardDepths: number[] = [];

  for (const element of board.elements) {
    while (cardDepths.length > 0 && (cardDepths[cardDepths.length - 1] ?? 0) >= element.depth) cardDepths.pop();
    const card = isCard(element);
    if (card && cardDepths.length > 0) report("nested-card", element, "A bordered or shadowed, rounded card sits inside another card.");
    if (card) cardDepths.push(element.depth);

    const text = element.text.trim();
    const hasText = text.length > 0;
    const clipText = element.backgroundClip.includes("text");

    const invisible = (parseColor(element.color)?.a ?? 1) === 0;
    if (hasText && !element.disabled && !clipText && !invisible) {
      if (element.background === null) {
        unknownContrast += 1;
      } else {
        const foreground = composite(element.color, element.background);
        const ratio = contrastRatio(foreground, element.background);
        if (!readable(ratio, { large: isLargeText(element) })) {
          report(
            "contrast",
            element,
            `Contrast ${ratio.toFixed(2)}:1 is below ${isLargeText(element) ? "3" : "4.5"}:1 for this text size.`,
          );
        }
      }
    }

    if (clipText && element.gradient) report("gradient-text", element, "Gradient text is refused; set the text in one solid colour.");

    if (
      hasText &&
      isEmojiOnly(text) &&
      (element.interactive || element.inButtonOrLink || element.tag === "li" || element.inHeading || element.isHeading || text.length <= 4)
    ) {
      report("emoji-icon", element, "An emoji stands in for an icon; use the icon set instead.");
    }

    if (transitionsAll(element.transitionProperty, element.transitionDuration)) {
      report("transition-all", element, "`transition-property: all` animates more than intended; name the properties.");
    }

    if (isUndersized(element) && crowded(element, targets)) {
      report("target-size", element, `The target is ${Math.round(element.box.width)}×${Math.round(element.box.height)}px, under 24×24 and too close to another target.`);
    }

    if (
      hasText &&
      !element.isHeading &&
      element.fontSize <= 14 &&
      element.letterSpacing > 0 &&
      element.followedByHeading &&
      (element.textTransform === "uppercase" || isAllCapsWords(text))
    ) {
      report("eyebrow", element, "A small uppercase, spaced label before a heading reads as an eyebrow; make it a real heading.");
    }

    if (hasText && !element.isHeading && !element.interactive && element.fontSize < 12) {
      report("small-text", element, `Body text is ${element.fontSize}px, below 12px.`);
    }

    if (element.lineLength !== null && element.lineLength > 80) {
      report("measure", element, `The line runs about ${Math.round(element.lineLength)} characters, over 80.`);
    }

    if (
      board.width <= 500 &&
      (element.tag === "input" || element.tag === "select" || element.tag === "textarea") &&
      element.fontSize < 16
    ) {
      report("input-zoom", element, `A form field at ${element.fontSize}px makes the phone zoom on focus; use 16px or more.`);
    }
  }

  if (unknownContrast > 0) {
    findings.push({
      rule: "contrast-unknown",
      severity: RULES["contrast-unknown"],
      board: board.board,
      selector: "(board)",
      message: `${unknownContrast} text element${unknownContrast === 1 ? "" : "s"} sit on a background the check cannot read (a gradient or image).`,
    });
  }

  return findings;
};
