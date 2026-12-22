import assert from "node:assert/strict";
import { afterEach, before, describe, it } from "node:test";
import View from "@lightstart/light";
import { defineComponent } from "@lightstart/light";
import { html, key } from "@lightstart/light/html";
import T from "@lightstart/light/types";

const { default: listDef } = await import("./message-list.js");
const { default: spinnerDef } = await import("../feedback/spinner.js");
const { default: badgeDef } = await import("./badge.js");
const { default: iconDef } = await import("./icon.js");

const parentDef = defineComponent({
  tag: "lc-test-chat",
  props: { items: T.array({ defaultValue: () => [] }) },
  render() {
    return html`<lc-message-list style="display:flex;height:200px;width:240px;">${this.items.map((item) => key(item, html`<div style="height:60px;flex:none;">${item}</div>`))}</lc-message-list>`;
  },
});

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
const frame = () => new Promise((resolve) => requestAnimationFrame(() => resolve(undefined)));
/** @param {() => boolean} condition */
const until = async (condition, ms = 1000) => {
  const start = performance.now();
  while (performance.now() - start < ms) {
    if (condition()) return;
    await frame();
  }
  assert.ok(condition(), "condition met before timeout");
};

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

/**
 * @param {{ count?: number, height?: number, props?: Record<string, string> }} [options]
 */
const mountList = async ({ count = 8, height = 200, props = {} } = {}) => {
  const el = /** @type {any} */ (document.createElement("lc-message-list"));
  el.style.cssText = `display: flex; height: ${height}px; width: 240px;`;
  for (const [name, value] of Object.entries(props)) el.setAttribute(name, value);
  for (let i = 0; i < count; i++) el.append(makeMessage(`Message ${i}`));
  document.body.append(el);
  mounted.push(el);
  await tick();
  await el.$requestUpdate();
  const viewport = el.querySelector("[part~=lc-message-list-viewport]");
  await until(() => viewport.scrollHeight > viewport.clientHeight);
  await frame();
  return { el, viewport };
};

/** @param {string} text @param {number} [height] */
const makeMessage = (text, height = 60) => {
  const item = document.createElement("div");
  item.style.cssText = `height:${height}px; flex:none; box-sizing:border-box;`;
  item.textContent = text;
  return item;
};

/** @param {HTMLElement} viewport */
const atEnd = (viewport) => viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight <= 1;

/** @param {HTMLElement} viewport @param {number} top */
const scrollTo = async (viewport, top) => {
  viewport.scrollTop = top;
  await frame();
  await frame();
};

describe("@lightstart/light - lc-message-list", () => {
  before(async () => {
    if (!customElements.get("lc-spinner")) View.define("lc-spinner", spinnerDef);
    if (!customElements.get("lc-badge")) View.define("lc-badge", badgeDef);
    if (!customElements.get("lc-icon")) View.define("lc-icon", iconDef);
    if (!customElements.get("lc-message-list")) View.define("lc-message-list", listDef);
    if (!customElements.get("lc-test-chat")) View.define("lc-test-chat", parentDef);
    await loadStyles("message-list", "spinner", "badge", "icon");
  });

  afterEach(async () => {
    for (const el of mounted.splice(0)) el.remove();
    await tick();
  });

  it("starts at the end and stays there when a message arrives", async () => {
    const { el, viewport } = await mountList();
    assert.ok(atEnd(viewport), "starts at the end");
    const before = viewport.scrollHeight;
    el.append(makeMessage("New"));
    await until(() => viewport.scrollHeight > before && atEnd(viewport));
    assert.ok(atEnd(viewport), "still at the end after the new message");
  });

  it("does not move when a message arrives while the reader is scrolled up", async () => {
    const { el, viewport } = await mountList();
    await scrollTo(viewport, 120);
    assert.equal(atEnd(viewport), false);
    const top = viewport.scrollTop;
    el.append(makeMessage("Arrived"));
    await until(() => viewport.scrollHeight > 8 * 60 + 60);
    await frame();
    assert.ok(Math.abs(viewport.scrollTop - top) < 1, `scrollTop stayed at ${top}, got ${viewport.scrollTop}`);
    assert.equal(atEnd(viewport), false);
  });

  it("keeps the first visible message in place when older messages are prepended", async () => {
    const parent = /** @type {any} */ (document.createElement("lc-test-chat"));
    parent.items = Array.from({ length: 8 }, (_, i) => `Message ${i}`);
    document.body.append(parent);
    mounted.push(parent);
    await tick();
    await parent.$requestUpdate();
    await tick();
    const el = parent.querySelector("lc-message-list");
    const viewport = el.querySelector("[part~=lc-message-list-viewport]");
    await until(() => viewport.scrollHeight > viewport.clientHeight);
    await scrollTo(viewport, 180);
    const slot = el.querySelector("[part~=lc-message-list-content] > slot");
    const anchor = [...slot.children].find((child) => child.getBoundingClientRect().bottom > viewport.getBoundingClientRect().top);
    assert.ok(anchor);
    assert.equal(anchor.textContent, "Message 2");
    const before = anchor.getBoundingClientRect().top - viewport.getBoundingClientRect().top;
    parent.items = ["Older 0", "Older 1", "Older 2", ...parent.items];
    await parent.$requestUpdate();
    await until(() => viewport.scrollTop > 300);
    await frame();
    assert.equal(anchor.textContent, "Message 2");
    const after = anchor.getBoundingClientRect().top - viewport.getBoundingClientRect().top;
    assert.ok(Math.abs(after - before) < 2, `anchor moved ${Math.abs(after - before)}px`);
  });

  it("keeps a message in place, not a day's label that moves to the new top", async () => {
    View.define("lc-test-days", {
      props: { items: T.array({ defaultValue: [] }) },
      render() {
        return html`<lc-message-list style="display: flex; height: 200px; width: 240px;">${[
          key("day", html`<div style="height: 40px; flex: none">Monday</div>`),
          ...this.items.map((/** @type {string} */ text) => key(text, html`<lc-message style="display: block; height: 60px; flex: none">${text}</lc-message>`)),
        ]}</lc-message-list>`;
      },
    });
    const parent = /** @type {any} */ (document.createElement("lc-test-days"));
    parent.items = Array.from({ length: 8 }, (_, i) => `Message ${i}`);
    document.body.append(parent);
    mounted.push(parent);
    await until(() => parent.querySelectorAll("lc-message").length === 8);
    const viewport = parent.querySelector("[part~=lc-message-list-viewport]");
    await until(() => viewport.scrollHeight > viewport.clientHeight);
    await until(() => {
      viewport.scrollTop = 10;
      return parent.querySelector("[part~=lc-message-list-jump]") !== null;
    });
    await frame();
    assert.equal(viewport.scrollTop, 10);
    const first = [...parent.querySelectorAll("lc-message")].find((one) => one.textContent === "Message 0");
    const before = first.getBoundingClientRect().top;
    parent.items = ["Older 0", "Older 1", "Older 2", ...parent.items];
    await until(() => parent.querySelectorAll("lc-message").length === 11);
    await frame();
    await frame();
    const moved = first.getBoundingClientRect().top - before;
    assert.ok(Math.abs(moved) < 2, `moved ${moved}px`);
  });

  it("stays at the end when its own height shrinks", async () => {
    const { el, viewport } = await mountList();
    assert.ok(atEnd(viewport));
    el.style.height = "100px";
    await until(() => viewport.clientHeight <= 100 && atEnd(viewport));
    assert.ok(atEnd(viewport), "still at the end after shrinking");
  });

  it("shows the jump button and unread count away from the end, and scrolls back", async () => {
    const { el, viewport } = await mountList({ props: { unread: "5" } });
    assert.equal(el.querySelector("[part~=lc-message-list-jump]"), null);
    const changes = [];
    el.addEventListener("end-change", (e) => changes.push(/** @type {CustomEvent<{ atEnd: boolean }>} */ (e).detail.atEnd));
    await scrollTo(viewport, 0);
    await until(() => el.querySelector("[part~=lc-message-list-jump]"));
    assert.deepEqual(changes, [false]);
    assert.equal(el.querySelector("[part~=lc-message-list-unread]")?.textContent, "5");
    el.scrollToEnd();
    await until(() => atEnd(viewport));
    await until(() => !el.querySelector("[part~=lc-message-list-jump]"));
    assert.deepEqual(changes, [false, true]);
  });

  it("loads older once near the top, and again only after content changes", async () => {
    const { el, viewport } = await mountList({ props: { threshold: "48" } });
    let loads = 0;
    el.addEventListener("load-older", () => loads++);
    await scrollTo(viewport, 0);
    await until(() => loads === 1);
    await scrollTo(viewport, 10);
    await frame();
    assert.equal(loads, 1, "still locked while content has not changed");
    el.prepend(makeMessage("Older"));
    await until(() => viewport.scrollHeight > 9 * 60);
    await scrollTo(viewport, 0);
    await until(() => loads === 2);
    assert.equal(loads, 2);
  });

  it("is a named log, draws a busy mark while loading, and honours reduced motion in scrollToEnd", async () => {
    const { el, viewport } = await mountList({ props: { loading: "", ariaLabel: "Chat with Ana" } });
    const log = el.querySelector("[role=log]");
    assert.equal(log, viewport);
    assert.equal(log.getAttribute("aria-label"), "Chat with Ana");
    assert.ok(el.querySelector("[part~=lc-message-list-loading]"));
    await scrollTo(viewport, 0);
    const real = globalThis.matchMedia;
    globalThis.matchMedia = /** @type {typeof globalThis.matchMedia} */ (() => /** @type {MediaQueryList} */ ({
      matches: true, media: "(prefers-reduced-motion: reduce)", onchange: null, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {}, dispatchEvent: () => false,
    }));
    try {
      el.scrollToEnd({ smooth: true });
      assert.ok(atEnd(viewport), "reduced motion jumps straight to the end");
    } finally {
      globalThis.matchMedia = real;
    }
  });
});
