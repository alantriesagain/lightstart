import assert from "node:assert/strict";
import { afterEach, before, describe, it } from "node:test";
import View from "@lightstart/light";

const { default: linkDef } = await import("../display/link.js");
const { default: buttonDef } = await import("../display/button.js");
const { default: clipboardDef } = await import("./clipboard.js");

const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

/** @type {Element[]} */
const mounted = [];

const realClipboard = navigator.clipboard;
const realExec = document.execCommand;

/** @param {unknown} value */
const stubClipboard = (value) => Object.defineProperty(navigator, "clipboard", { configurable: true, value });

/** @param {unknown} value */
const stubExec = (value) => Object.defineProperty(document, "execCommand", { configurable: true, value });

/** @typedef {HTMLElement & { text: string, copied: boolean, failed: boolean, $requestUpdate: () => Promise<void> }} Clipboard */

const mount = async () => {
  const el = /** @type {Clipboard} */ (document.createElement("lc-clipboard"));
  el.text = "pnpm add @lightstart/light";
  document.body.append(el);
  mounted.push(el);
  await el.$requestUpdate();
  return el;
};

/** @param {Clipboard} el */
const press = async (el) => {
  /** @type {HTMLButtonElement} */ (el.querySelector(".clipboard-button button")).click();
  await settle();
};

/** @param {Clipboard} el */
const label = (el) => el.querySelector(".clipboard-button")?.textContent?.trim();

describe("@lightstart/light - lc-clipboard", () => {
  before(() => {
    if (!customElements.get("lc-link")) View.define("lc-link", linkDef);
    if (!customElements.get("lc-button")) View.define("lc-button", buttonDef);
    if (!customElements.get("lc-clipboard")) View.define("lc-clipboard", clipboardDef);
  });

  afterEach(async () => {
    for (const el of mounted.splice(0)) el.remove();
    stubClipboard(realClipboard);
    stubExec(realExec);
    await settle();
  });

  it("uses the Clipboard API when the page has it", async () => {
    /** @type {string[]} */
    const written = [];
    stubClipboard({ writeText: async (/** @type {string} */ text) => { written.push(text); } });
    const el = await mount();
    /** @type {unknown[]} */
    const copies = [];
    el.addEventListener("copy", (e) => copies.push(/** @type {CustomEvent} */ (e).detail));
    await press(el);
    assert.deepEqual(written, [el.text]);
    assert.equal(el.copied, true);
    assert.equal(el.failed, false);
    assert.equal(copies.length, 1);
    assert.equal(label(el), "Copied");
  });

  it("falls back to a hidden field where the Clipboard API is missing, and still says it copied", async () => {
    stubClipboard(undefined);
    /** @type {string[]} */
    const commands = [];
    stubExec((/** @type {string} */ command) => {
      commands.push(command);
      return true;
    });
    const el = await mount();
    let copies = 0;
    el.addEventListener("copy", () => copies++);
    await press(el);
    assert.deepEqual(commands, ["copy"]);
    assert.equal(el.copied, true);
    assert.equal(el.failed, false);
    assert.equal(copies, 1);
    assert.equal(label(el), "Copied");
    assert.equal(document.querySelector("textarea"), null, "the temporary field is gone");
  });

  it("reports a copy that neither path could make", async () => {
    stubClipboard(undefined);
    stubExec(() => false);
    const el = await mount();
    let copies = 0;
    let errors = 0;
    el.addEventListener("copy", () => copies++);
    el.addEventListener("error", () => errors++);
    await press(el);
    assert.equal(el.copied, false);
    assert.equal(el.failed, true);
    assert.equal(copies, 0);
    assert.equal(errors, 1);
    assert.equal(label(el), "Copy failed");
  });

  it("falls back when the Clipboard API refuses the write", async () => {
    stubClipboard({ writeText: () => Promise.reject(new DOMException("denied", "NotAllowedError")) });
    stubExec(() => true);
    const el = await mount();
    await press(el);
    assert.equal(el.copied, true);
    assert.equal(el.failed, false);
  });
});
