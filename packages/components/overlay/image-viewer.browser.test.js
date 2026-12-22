import assert from "node:assert/strict";
import { afterEach, before, describe, it } from "node:test";
import View from "@lightstart/light";

const { default: viewerDef } = await import("./image-viewer.js");
const { default: iconDef } = await import("../display/icon.js");

const PICTURE = "data:image/svg+xml," + encodeURIComponent("<svg xmlns='http://www.w3.org/2000/svg' width='600' height='400'><path d='M0 0h600v400H0z'/></svg>");
const pause = (ms = 60) => new Promise((next) => setTimeout(next, ms));

/** @type {Element[]} */
const mounted = [];
/** @type {string[]} */
let heard = [];

/** @param {Record<string, unknown>} props */
const mount = async (props) => {
  heard = [];
  const el = /** @type {any} */ (document.createElement("lc-image-viewer"));
  Object.assign(el, props);
  el.setPointerCapture = () => {};
  for (const name of ["viewer-close", "viewer-retry"]) el.addEventListener(name, () => heard.push(name));
  document.body.append(el);
  mounted.push(el);
  await pause();
  return el;
};

/** @param {Element} el @param {string} name */
const part = (el, name) => /** @type {any} */ (el.querySelector(`[part~=lc-image-viewer-${name}]`));

/** @param {Element} el @param {string} type @param {number} id @param {number} x @param {number} y */
const point = (el, type, id, x, y) => part(el, "stage").dispatchEvent(new PointerEvent(type, { bubbles: true, composed: true, cancelable: true, pointerId: id, pointerType: "touch", isPrimary: id === 1, button: 0, buttons: type === "pointerup" ? 0 : 1, clientX: x, clientY: y }));

/** @param {Element} el @param {number} x @param {number} y */
const tap = (el, x, y) => {
  point(el, "pointerdown", 1, x, y);
  point(el, "pointerup", 1, x, y);
};

/** @param {Element} el */
const scaleOf = (el) => Number(/scale\(([\d.]+)\)/.exec(part(el, "image").style.transform)?.[1] ?? 1);

describe("@lightstart/light - lc-image-viewer", () => {
  before(() => {
    if (!customElements.get("lc-icon")) View.define("lc-icon", iconDef);
    if (!customElements.get("lc-image-viewer")) View.define("lc-image-viewer", viewerDef);
  });
  afterEach(() => {
    for (const el of mounted.splice(0)) el.remove();
  });

  it("covers the screen while it is open, and asks its host to close", async () => {
    const el = await mount({ src: PICTURE, label: "Beach" });
    assert.equal(el.querySelector("dialog").open, false);
    el.open = true;
    await pause();
    const dialog = el.querySelector("dialog");
    assert.ok(dialog.matches(":modal"));
    assert.equal(dialog.getAttribute("aria-label"), "Beach");
    part(el, "close").click();
    dialog.dispatchEvent(new Event("cancel", { cancelable: true }));
    assert.deepEqual(heard, ["viewer-close", "viewer-close"]);
    assert.equal(dialog.open, true, "it is the host's to close");
    el.open = false;
    await pause();
    assert.equal(dialog.open, false);
  });

  it("draws the small copy until the picture is there, and offers another try", async () => {
    const el = await mount({ open: true, preview: PICTURE, state: "loading" });
    assert.ok(part(el, "image").hasAttribute("data-waiting"));
    assert.ok(part(el, "spinner"));
    el.state = "failed";
    await pause();
    assert.equal(part(el, "spinner"), null);
    part(el, "retry").click();
    assert.deepEqual(heard, ["viewer-retry"]);
    el.src = PICTURE;
    await pause();
    assert.equal(part(el, "retry"), null);
    assert.equal(part(el, "image").hasAttribute("data-waiting"), false);
  });

  it("zooms with a double tap and back, and with two fingers", async () => {
    const el = await mount({ open: true, src: PICTURE });
    tap(el, 200, 200);
    tap(el, 200, 200);
    assert.equal(scaleOf(el), 2.5);
    await pause(400);
    tap(el, 200, 200);
    tap(el, 200, 200);
    assert.equal(scaleOf(el), 1);
    point(el, "pointerdown", 1, 180, 200);
    point(el, "pointerdown", 2, 220, 200);
    point(el, "pointermove", 2, 300, 200);
    await pause();
    assert.equal(scaleOf(el), 3);
    point(el, "pointerup", 2, 300, 200);
    point(el, "pointerup", 1, 180, 200);
    assert.equal(scaleOf(el), 3, "it stays as the fingers left it");
    assert.deepEqual(heard, []);
  });

  it("closes when it is pulled down, and not by a short pull nor while it is zoomed", async () => {
    const el = await mount({ open: true, src: PICTURE });
    const pull = async (/** @type {number} */ far) => {
      point(el, "pointerdown", 1, 200, 200);
      point(el, "pointermove", 1, 200, 200 + far);
      await pause();
      point(el, "pointerup", 1, 200, 200 + far);
    };
    await pull(60);
    assert.deepEqual(heard, []);
    tap(el, 200, 200);
    tap(el, 200, 200);
    await pull(200);
    assert.deepEqual(heard, []);
    tap(el, 200, 200);
    tap(el, 200, 200);
    await pull(200);
    assert.deepEqual(heard, ["viewer-close"]);
  });
});
