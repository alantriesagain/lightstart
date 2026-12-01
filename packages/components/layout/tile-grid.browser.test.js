import assert from "node:assert/strict";
import { afterEach, before, describe, it } from "node:test";
import View from "@lightstart/light";

const { default: tileGridDef } = await import("./tile-grid.js");

const frame = () => new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));

/** @type {Element[]} */
const mounted = [];

const loadSheet = () => {
  const sheet = document.createElement("link");
  sheet.rel = "stylesheet";
  sheet.href = new URL("./tile-grid.css", import.meta.url).href;
  const loaded = new Promise((resolve) => { sheet.onload = resolve; sheet.onerror = resolve; });
  document.head.append(sheet);
  return loaded;
};

/**
 * @param {string} style
 * @param {boolean} fit
 */
const mount = async (style, fit = false) => {
  const el = /** @type {HTMLElement & { $requestUpdate: () => Promise<unknown> }} */ (document.createElement("lc-tile-grid"));
  el.setAttribute("style", style);
  if (fit) el.setAttribute("fit", "");
  /** @type {object[]} */
  const layouts = [];
  el.addEventListener("grid-layout", (/** @type {CustomEvent} */ e) => layouts.push(e.detail));
  const add = (/** @type {string} */ id, /** @type {number} */ cols, /** @type {number} */ steps, /** @type {number} */ priority, /** @type {string} */ slot = "") => {
    const child = document.createElement("div");
    child.id = id;
    child.dataset.cols = String(cols);
    child.dataset.steps = String(steps);
    child.dataset.priority = String(priority);
    if (slot) child.slot = slot;
    el.append(child);
  };
  add("person", 2, 4, 9);
  add("hub", 2, 4, 9);
  add("player", 4, 1, 7);
  add("files", 1, 2, 3);
  add("dock", 4, 1, 0, "dock");
  document.body.append(el);
  mounted.push(el);
  await frame();
  await el.$requestUpdate();
  await frame();
  return { el, layouts };
};

/** @param {string} id */
const box = (id) => /** @type {HTMLElement} */ (document.getElementById(id)).getBoundingClientRect();

describe("lc-tile-grid", () => {
  before(async () => {
    if (!customElements.get("lc-tile-grid")) View.define("lc-tile-grid", tileGridDef);
    await loadSheet();
  });

  afterEach(() => {
    for (const el of mounted.splice(0)) el.remove();
  });

  it("makes a square tile a unit wide and two steps tall", async () => {
    const { layouts } = await mount("display:block;width:328px");
    const person = box("person");
    assert.equal(Math.round(person.width), 161);
    assert.equal(Math.round(box("files").width), 78);
    assert.equal(Math.round(box("files").height), 78);
    const last = /** @type {{ unit: number, step: number }} */ (layouts.at(-1));
    assert.equal(last.unit, 77.5);
    assert.equal(last.step, 41.75);
  });

  it("packs the strip under the two squares and the dock last", async () => {
    await mount("display:block;width:328px");
    assert.ok(box("player").top > box("person").bottom);
    assert.ok(box("files").top > box("player").bottom);
    assert.ok(box("dock").top > box("files").bottom);
  });

  it("takes the lowest priority out when it fits to a short height", async () => {
    const { layouts } = await mount("display:block;width:328px;height:250px", true);
    const files = /** @type {HTMLElement} */ (document.getElementById("files"));
    assert.ok(files.hasAttribute("data-grid-out"));
    assert.equal(getComputedStyle(files).display, "none");
    assert.equal(/** @type {{ out: number }} */ (layouts.at(-1)).out, 1);
    assert.ok(box("dock").bottom <= /** @type {Element} */ (mounted[0]).getBoundingClientRect().bottom + 0.5);
  });
});
