import assert from "node:assert/strict";
import { afterEach, before, describe, it } from "node:test";
import View from "@lightstart/light";

const { default: liveTileDef } = await import("./live-tile.js");

const frame = () => new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));

/** @typedef {HTMLElement & { flipped: boolean, canTurn: boolean, turn: () => boolean, $requestUpdate: () => Promise<unknown> }} LiveTile */

/** @type {Element[]} */
const mounted = [];

const loadSheet = () => {
  const sheet = document.createElement("link");
  sheet.rel = "stylesheet";
  sheet.href = new URL("./live-tile.css", import.meta.url).href;
  const loaded = new Promise((resolve) => { sheet.onload = resolve; sheet.onerror = resolve; });
  document.head.append(sheet);
  return loaded;
};

/** @param {boolean} withBack */
const mount = async (withBack) => {
  const el = /** @type {LiveTile} */ (document.createElement("lc-live-tile"));
  el.style.cssText = "width:100px;height:100px;--lc-live-tile-duration:0s";
  const front = document.createElement("div");
  front.textContent = "front";
  el.append(front);
  if (withBack) {
    const back = document.createElement("div");
    back.slot = "back";
    back.textContent = "back";
    el.append(back);
  }
  document.body.append(el);
  mounted.push(el);
  await frame();
  await el.$requestUpdate();
  return el;
};

/**
 * @param {LiveTile} el
 * @param {string} part
 */
const face = (el, part) => /** @type {HTMLElement} */ (el.querySelector(`[part~=lc-live-tile-${part}]`));

describe("lc-live-tile", () => {
  before(async () => {
    if (!customElements.get("lc-live-tile")) View.define("lc-live-tile", liveTileDef);
    await loadSheet();
  });

  afterEach(() => {
    for (const el of mounted.splice(0)) el.remove();
  });

  it("shows the front and hides the back until it turns", async () => {
    const el = await mount(true);
    assert.equal(face(el, "front").getAttribute("aria-hidden"), "false");
    assert.equal(face(el, "back").getAttribute("aria-hidden"), "true");
    assert.equal(face(el, "back").textContent?.trim(), "back");
    assert.equal(Math.round(face(el, "front").getBoundingClientRect().height), 100);
  });

  it("turns over, telling the page", async () => {
    const el = await mount(true);
    /** @type {boolean[]} */
    const turns = [];
    el.addEventListener("turn", (/** @type {Event} */ e) => turns.push(/** @type {CustomEvent<boolean>} */ (e).detail));
    assert.equal(el.turn(), true);
    await el.$requestUpdate();
    await frame();
    assert.equal(face(el, "back").getAttribute("aria-hidden"), "false");
    assert.equal(getComputedStyle(face(el, "back")).transform, "none");
    assert.notEqual(getComputedStyle(face(el, "front")).transform, "none");
    assert.deepEqual(turns, [true]);
  });

  it("does not turn when it has no back", async () => {
    const el = await mount(false);
    assert.equal(el.canTurn, false);
    assert.equal(el.turn(), false);
    assert.equal(el.flipped, false);
  });
});
