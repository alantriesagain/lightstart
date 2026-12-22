import assert from "node:assert/strict";
import { afterEach, before, describe, it } from "node:test";
import View from "@lightstart/light";

const { default: composerDef } = await import("./composer.js");
const { default: iconDef } = await import("../display/icon.js");

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

/** @param {string[]} names */
const loadStyles = async (...names) => {
  const css = (await Promise.all(names.map(async (name) =>
    (await fetch(new URL(`./${name}.css`, import.meta.url))).text()))).join("\n");
  const style = document.createElement("style");
  style.textContent = css;
  document.head.append(style);
  await tick();
};

/** @type {Element[]} */
const mounted = [];

/** @param {Record<string, string>} [props] */
const mount = async (props = {}) => {
  const el = /** @type {any} */ (document.createElement("lc-composer"));
  for (const [name, value] of Object.entries(props)) el.setAttribute(name, value);
  document.body.append(el);
  mounted.push(el);
  await tick();
  await el.$requestUpdate();
  return el;
};

/** @param {Element} el @param {string} text */
const type = (el, text) => {
  const field = /** @type {HTMLTextAreaElement} */ (el.querySelector("textarea"));
  field.value = text;
  field.dispatchEvent(new Event("input", { bubbles: true }));
  return field;
};

/** @param {Element} el @param {KeyboardEventInit & { key: string }} init */
const press = (el, init) => {
  const field = /** @type {HTMLTextAreaElement} */ (el.querySelector("textarea"));
  const event = new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init });
  field.dispatchEvent(event);
  return event;
};

/** @param {boolean} fine */
const pointer = (fine) => {
  const real = globalThis.matchMedia;
  globalThis.matchMedia = /** @type {typeof globalThis.matchMedia} */ ((query) => /** @type {MediaQueryList} */ ({
    matches: query.includes("pointer") ? fine : false,
    media: query,
    onchange: null,
    addListener() {},
    removeListener() {},
    addEventListener() {},
    removeEventListener() {},
    dispatchEvent: () => false,
  }));
  return () => { globalThis.matchMedia = real; };
};

describe("@lightstart/light - lc-composer", () => {
  before(async () => {
    if (!customElements.get("lc-icon")) View.define("lc-icon", iconDef);
    if (!customElements.get("lc-composer")) View.define("lc-composer", composerDef);
    await loadStyles("composer", "icon");
  });

  afterEach(async () => {
    for (const el of mounted.splice(0)) el.remove();
    await tick();
  });

  it("emits composer-input with the raw value and composer-send with the trimmed text", async () => {
    const el = await mount();
    /** @type {string[]} */
    const inputs = [];
    /** @type {string[]} */
    const sends = [];
    el.addEventListener("composer-input", (e) => inputs.push(/** @type {CustomEvent<{ value: string }>} */ (e).detail.value));
    el.addEventListener("composer-send", (e) => sends.push(/** @type {CustomEvent<{ value: string }>} */ (e).detail.value));
    type(el, "  Hello there  ");
    await el.$requestUpdate();
    assert.deepEqual(inputs, ["  Hello there  "]);
    assert.equal(el.value, "  Hello there  ");
    el.querySelector("[part~=lc-composer-send]").click();
    assert.deepEqual(sends, ["Hello there"]);
    assert.equal(/** @type {HTMLTextAreaElement} */ (el.querySelector("textarea")).value, "  Hello there  ", "it does not clear itself");
  });

  it("keeps the focus in the text when Send is pressed, so the keyboard stays", async () => {
    const el = await mount();
    const field = type(el, "hi");
    field.focus();
    await tick();
    const pressed = new MouseEvent("mousedown", { bubbles: true, cancelable: true });
    el.querySelector("[part~=lc-composer-send]").dispatchEvent(pressed);
    assert.equal(pressed.defaultPrevented, true);
    assert.equal(document.activeElement, field);
  });

  it("does not send empty text, and disables Send while busy or disabled", async () => {
    const el = await mount();
    let sends = 0;
    el.addEventListener("composer-send", () => sends++);
    el.querySelector("[part~=lc-composer-send]").click();
    press(el, { key: "Enter" });
    assert.equal(sends, 0);
    type(el, "Hi");
    await el.$requestUpdate();
    const send = el.querySelector("[part~=lc-composer-send]");
    el.busy = true;
    await el.$requestUpdate();
    assert.equal(send.disabled, true);
    send.click();
    press(el, { key: "Enter" });
    assert.equal(sends, 0);
    el.busy = false;
    el.disabled = true;
    await el.$requestUpdate();
    send.click();
    assert.equal(sends, 0);
  });

  it("sends on Enter with a fine pointer in auto, makes a new line on touch, and Shift+Enter always makes a new line", async () => {
    const restore = pointer(true);
    try {
      const el = await mount();
      type(el, "Hello");
      await el.$requestUpdate();
      let sends = 0;
      el.addEventListener("composer-send", () => sends++);
      const sent = press(el, { key: "Enter" });
      assert.equal(sent.defaultPrevented, true);
      assert.equal(sends, 1);
      const shifted = press(el, { key: "Enter", shiftKey: true });
      assert.equal(shifted.defaultPrevented, false);
      assert.equal(sends, 1);
    } finally {
      restore();
    }
    const restoreTouch = pointer(false);
    try {
      const el = await mount();
      type(el, "Hello");
      await el.$requestUpdate();
      let sends = 0;
      el.addEventListener("composer-send", () => sends++);
      const touch = press(el, { key: "Enter" });
      assert.equal(touch.defaultPrevented, false);
      assert.equal(sends, 0);
      assert.equal(press(el, { key: "Enter", shiftKey: true }).defaultPrevented, false);
      assert.equal(sends, 0);
    } finally {
      restoreTouch();
    }
  });

  it("honours enter=send and enter=newline, and never sends while an IME is composing", async () => {
    const restore = pointer(false);
    try {
      const forced = await mount({ enter: "send" });
      type(forced, "Send me");
      await forced.$requestUpdate();
      let sends = 0;
      forced.addEventListener("composer-send", () => sends++);
      assert.equal(press(forced, { key: "Enter" }).defaultPrevented, true);
      assert.equal(sends, 1);

      const newline = await mount({ enter: "newline" });
      type(newline, "Line");
      await newline.$requestUpdate();
      let newlineSends = 0;
      newline.addEventListener("composer-send", () => newlineSends++);
      assert.equal(press(newline, { key: "Enter" }).defaultPrevented, false);
      assert.equal(newlineSends, 0);

      const field = /** @type {HTMLTextAreaElement} */ (forced.querySelector("textarea"));
      field.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true }));
      field.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
      assert.equal(sends, 1, "no send during composition");
      field.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true }));
      field.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
      assert.equal(sends, 2, "sends again once composition ends");
    } finally {
      restore();
    }
  });

  it("grows with the text up to maxRows and then scrolls, and shrinks back", async () => {
    const el = await mount({ maxRows: "3" });
    el.style.width = "220px";
    const field = type(el, "one");
    await el.$requestUpdate();
    const one = field.getBoundingClientRect().height;
    const many = Array.from({ length: 12 }, (_, i) => `line ${i} with enough words to wrap`).join("\n");
    type(el, many);
    await el.$requestUpdate();
    const box = getComputedStyle(field);
    const lineHeight = Number.parseFloat(box.lineHeight);
    const padding = Number.parseFloat(box.paddingTop) + Number.parseFloat(box.paddingBottom);
    const border = Number.parseFloat(box.borderTopWidth) + Number.parseFloat(box.borderBottomWidth);
    const max = lineHeight * 3 + padding + border;
    const grown = field.getBoundingClientRect().height;
    assert.ok(grown > one, "grew with the text");
    assert.ok(grown <= max + 1, `capped at three rows: ${grown} vs ${max}`);
    assert.equal(field.style.overflowY, "auto", "scrolls past the cap");
    type(el, "short");
    await el.$requestUpdate();
    assert.ok(field.getBoundingClientRect().height < grown, "shrinks back");
    assert.equal(field.style.overflowY, "hidden");
  });

  it("shows the end slot in place of Send while empty, and renders start and above slots", async () => {
    const el = await mount({ placeholder: "Type here", label: "Message Ana" });
    const field = /** @type {HTMLTextAreaElement} */ (el.querySelector("textarea"));
    assert.equal(field.placeholder, "Type here");
    assert.equal(field.getAttribute("aria-label"), "Message Ana");
    const send = el.querySelector("[part~=lc-composer-send]");
    const end = el.querySelector("[part~=lc-composer-end]");
    assert.equal(send.hidden, true);
    assert.equal(end.hidden, false);

    const start = document.createElement("button");
    start.slot = "start";
    start.textContent = "Attach";
    const mic = document.createElement("button");
    mic.slot = "end";
    mic.textContent = "Mic";
    const above = document.createElement("div");
    above.slot = "above";
    above.textContent = "Replying";
    el.append(start, mic, above);
    await tick();
    assert.equal(el.querySelector("slot[name=start] > button")?.textContent, "Attach");
    assert.equal(el.querySelector("slot[name=end] > button")?.textContent, "Mic");
    assert.equal(el.querySelector("slot[name=above] > div")?.textContent, "Replying");

    type(el, "Hello");
    await el.$requestUpdate();
    assert.equal(send.hidden, false);
    assert.equal(end.hidden, true);
  });

  it("has 16px or larger type and 44px targets", async () => {
    const el = await mount();
    const field = /** @type {HTMLTextAreaElement} */ (el.querySelector("textarea"));
    assert.ok(Number.parseFloat(getComputedStyle(field).fontSize) >= 16);
    assert.ok(field.getBoundingClientRect().height >= 44);
    type(el, "Hi");
    await el.$requestUpdate();
    const send = el.querySelector("[part~=lc-composer-send]");
    assert.ok(send.getBoundingClientRect().width >= 44);
    assert.ok(send.getBoundingClientRect().height >= 44);
  });
});
