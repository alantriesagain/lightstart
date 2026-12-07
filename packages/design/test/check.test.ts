/**
 * @file The design rules: a fixture per rule, its passing and failing cases, the large-text
 * threshold, and the inline-link exemption.
 */
import { done, eqn, ok } from "@lightstart/test/assert.ts";
import { checkBoard } from "../check.ts";
import type { BoardFacts, ElementFacts } from "../check.ts";

const fact = (overrides: Partial<ElementFacts> = {}): ElementFacts => ({
  tag: "div",
  selector: "div",
  text: "",
  color: "rgb(0, 0, 0)",
  background: "rgb(255, 255, 255)",
  fontSize: 16,
  fontWeight: 400,
  textTransform: "none",
  letterSpacing: 0,
  lineLength: null,
  box: { x: 0, y: 0, width: 200, height: 100 },
  interactive: false,
  inParagraph: false,
  inButtonOrLink: false,
  inHeading: false,
  isHeading: false,
  followedByHeading: false,
  disabled: false,
  backgroundClip: "border-box",
  gradient: false,
  transitionProperty: "none",
  transitionDuration: "0s",
  hasBorder: false,
  hasShadow: false,
  hasRadius: false,
  depth: 1,
  ...overrides,
});

const board = (elements: ElementFacts[], width = 800): BoardFacts => ({ board: "Home", width, height: 800, elements });
const rules = (elements: ElementFacts[], width = 800): string[] => checkBoard(board(elements, width)).map((finding) => finding.rule);
const has = (elements: ElementFacts[], rule: string, width = 800): boolean => rules(elements, width).includes(rule);

ok("low contrast text is an error", has([fact({ text: "Hello", color: "rgb(119, 119, 119)" })], "contrast"));
ok("black on white passes", !has([fact({ text: "Hello", color: "rgb(0, 0, 0)" })], "contrast"));
ok("large text needs only 3:1", !has([fact({ text: "Hello", color: "rgb(119, 119, 119)", fontSize: 24 })], "contrast"));
ok("18.66px at weight 700 counts as large", !has([fact({ text: "Hello", color: "rgb(119, 119, 119)", fontSize: 18.66, fontWeight: 700 })], "contrast"));
ok("18.66px at weight 400 does not", has([fact({ text: "Hello", color: "rgb(119, 119, 119)", fontSize: 18.66, fontWeight: 400 })], "contrast"));
ok("a disabled control is skipped", !has([fact({ text: "Hello", color: "rgb(119, 119, 119)", disabled: true })], "contrast"));
const unknown = checkBoard(board([fact({ text: "A", background: null }), fact({ text: "B", background: null })]));
eqn("an unknown background is one warning per board", unknown.filter((finding) => finding.rule === "contrast-unknown").length, 1);
ok("the unknown-background warning counts the elements", unknown[0]?.message.startsWith("2 ") ?? false);

ok("gradient text is an error", has([fact({ text: "Hi", backgroundClip: "text", gradient: true })], "gradient-text"));
ok("clipped text without a gradient passes", !has([fact({ text: "Hi", backgroundClip: "text", gradient: false })], "gradient-text"));

ok("an emoji-only button is an error", has([fact({ text: "😀", tag: "button", interactive: true, box: { x: 0, y: 0, width: 40, height: 40 } })], "emoji-icon"));
ok("an emoji in a sentence passes", !has([fact({ text: "Hello 😀", tag: "p" })], "emoji-icon"));
ok("a plain word passes", !has([fact({ text: "Save", tag: "button", interactive: true, box: { x: 0, y: 0, width: 40, height: 40 } })], "emoji-icon"));

ok("transitioning all is an error", has([fact({ transitionProperty: "all", transitionDuration: "0.2s" })], "transition-all"));
ok("all with no duration passes", !has([fact({ transitionProperty: "all", transitionDuration: "0s" })], "transition-all"));
ok("a named property passes", !has([fact({ transitionProperty: "opacity", transitionDuration: "0.2s" })], "transition-all"));

ok("a lone small target has the space it needs", !has([fact({ tag: "button", interactive: true, box: { x: 0, y: 0, width: 20, height: 20 } })], "target-size"));
ok(
  "a small target beside another is an error",
  has(
    [
      fact({ tag: "button", interactive: true, box: { x: 0, y: 0, width: 20, height: 20 } }),
      fact({ tag: "button", interactive: true, box: { x: 22, y: 0, width: 20, height: 20 } }),
    ],
    "target-size",
  ),
);
ok(
  "small targets 24px apart pass",
  !has(
    [
      fact({ tag: "a", interactive: true, box: { x: 0, y: 0, width: 80, height: 20 } }),
      fact({ tag: "a", interactive: true, box: { x: 0, y: 30, width: 80, height: 20 } }),
    ],
    "target-size",
  ),
);
ok("transparent text is not checked for contrast", !has([fact({ text: "Hi", color: "rgba(0, 0, 0, 0)" })], "contrast"));
ok("a target over 24px passes", !has([fact({ tag: "button", interactive: true, box: { x: 0, y: 0, width: 30, height: 30 } })], "target-size"));
ok(
  "an inline link inside a paragraph is exempt",
  !has([fact({ tag: "a", interactive: true, inParagraph: true, box: { x: 0, y: 0, width: 12, height: 20 } })], "target-size"),
);

ok(
  "a small spaced uppercase label before a heading is an eyebrow",
  has([fact({ text: "SECTION ONE", fontSize: 12, letterSpacing: 1, followedByHeading: true })], "eyebrow"),
);
ok("the same label without spacing passes", !has([fact({ text: "SECTION ONE", fontSize: 12, letterSpacing: 0, followedByHeading: true })], "eyebrow"));
ok("the same label without a following heading passes", !has([fact({ text: "SECTION ONE", fontSize: 12, letterSpacing: 1 })], "eyebrow"));

ok(
  "a card inside a card is a warning",
  has(
    [
      fact({ hasBorder: true, hasRadius: true, box: { x: 0, y: 0, width: 300, height: 300 }, depth: 1 }),
      fact({ hasShadow: true, hasRadius: true, box: { x: 10, y: 10, width: 200, height: 200 }, depth: 2 }),
    ],
    "nested-card",
  ),
);
ok("a lone card passes", !has([fact({ hasBorder: true, hasRadius: true, box: { x: 0, y: 0, width: 300, height: 300 } })], "nested-card"));

ok("body text below 12px is a warning", has([fact({ text: "Body", fontSize: 11 })], "small-text"));
ok("12px body text passes", !has([fact({ text: "Body", fontSize: 12 })], "small-text"));

ok("a line over 80 characters is a warning", has([fact({ tag: "p", text: "Long", lineLength: 90 })], "measure"));
ok("a line at 80 characters passes", !has([fact({ tag: "p", text: "Long", lineLength: 80 })], "measure"));

ok("a small input on a phone board is a warning", has([fact({ tag: "input", interactive: true, fontSize: 14, box: { x: 0, y: 0, width: 100, height: 40 } })], "input-zoom", 390));
ok("the same input on a wide board passes", !has([fact({ tag: "input", interactive: true, fontSize: 14, box: { x: 0, y: 0, width: 100, height: 40 } })], "input-zoom", 800));
ok("a 16px input on a phone passes", !has([fact({ tag: "input", interactive: true, fontSize: 16, box: { x: 0, y: 0, width: 100, height: 40 } })], "input-zoom", 390));

done();
