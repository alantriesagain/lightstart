import assert from "node:assert/strict";
import { afterEach, before, describe, it } from "node:test";
import View from "@lightstart/light";
import indicator from "./pull-indicator.js";

View.define("lc-pull-indicator", indicator);

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

/** @type {Element[]} */
const mounted = [];

/** @param {Record<string, unknown>} props */
const mount = async (props) => {
  const el = /** @type {any} */ (document.createElement("lc-pull-indicator"));
  Object.assign(el, props);
  document.body.append(el);
  mounted.push(el);
  await tick();
  await el.$requestUpdate();
  return el;
};

/** @param {any} el */
const band = (el) => /** @type {HTMLElement} */ (el.querySelector(".lc-pull-indicator-band"));

/** @type {typeof globalThis.matchMedia | null} */
let realMatchMedia = null;

before(async () => {
  const link = document.createElement("link");
  link.rel = "stylesheet";
  link.href = "/feedback/pull-indicator.css";
  const loaded = new Promise((resolve) => { link.onload = resolve; link.onerror = resolve; });
  document.head.append(link);
  await loaded;
});

describe("@lightstart/light - lc-pull-indicator", () => {
  afterEach(() => {
    for (const el of mounted.splice(0)) el.remove();
    if (realMatchMedia !== null) {
      globalThis.matchMedia = realMatchMedia;
      realMatchMedia = null;
    }
  });

  it("draws nothing at rest, and takes no height per frame", async () => {
    const el = await mount({});
    assert.equal(el.querySelector(".lc-pull-indicator-knob"), null);
    assert.equal(el.hasAttribute("open"), false);
    assert.equal(band(el).style.height, "", "the band has no height to animate");
    assert.equal(band(el).style.getPropertyValue("--lc-pull-indicator-pull").trim(), "0px");
  });

  it("follows the pull with a transform, and says a release refreshes once past the threshold", async () => {
    const el = await mount({ pull: 30, threshold: 64 });
    assert.equal(band(el).style.height, "", "no height changes during a pull");
    assert.equal(band(el).style.getPropertyValue("--lc-pull-indicator-pull").trim(), "30px");
    assert.ok(el.querySelector(".lc-pull-indicator-knob lc-icon"));
    assert.equal(el.hasAttribute("ready"), false);
    assert.equal(band(el).getAttribute("aria-label"), "Pull to refresh");

    el.pull = 70;
    await el.$requestUpdate();
    assert.equal(el.hasAttribute("ready"), true);
    assert.equal(band(el).style.getPropertyValue("--lc-pull-indicator-pull").trim(), "70px");
    assert.equal(band(el).getAttribute("aria-label"), "Release to refresh");
  });

  it("shows a spinner while refreshing, however far it was pulled", async () => {
    const el = await mount({ pull: 0, refreshing: true });
    assert.ok(el.querySelector(".lc-pull-indicator-knob lc-spinner"));
    assert.equal(el.hasAttribute("ready"), false);
    assert.equal(el.hasAttribute("open"), false, "the band eases to its refreshing height");
    assert.equal(el.hasAttribute("refreshing"), true);
    assert.equal(band(el).getAttribute("aria-label"), "Refreshing");
  });

  it("draws the line variant from the centre, and turns it ready at the threshold", async () => {
    const el = await mount({ variant: "line", pull: 32, threshold: 64 });
    const line = /** @type {HTMLElement} */ (el.querySelector(".lc-pull-indicator-line"));
    assert.ok(line, "the line variant replaces the spinner");
    assert.equal(el.querySelector(".lc-pull-indicator-knob"), null);
    assert.equal(band(el).style.height, "", "the line grows with scaleX, not height");
    assert.equal(band(el).style.getPropertyValue("--lc-pull-indicator-progress").trim(), "0.5");
    assert.equal(el.hasAttribute("ready"), false);

    el.pull = 80;
    await el.$requestUpdate();
    assert.equal(el.hasAttribute("ready"), true);
    assert.equal(band(el).style.getPropertyValue("--lc-pull-indicator-progress").trim(), "1");
  });

  it("turns the line into five travelling dots while refreshing", async () => {
    const el = await mount({ variant: "line", pull: 0, refreshing: true });
    assert.equal(el.querySelectorAll(".lc-pull-indicator-dot").length, 5);
    assert.equal(el.hasAttribute("refreshing"), true);
    assert.equal(band(el).getAttribute("aria-label"), "Refreshing");
  });

  it("keeps a calm full-width line, not dots, under reduced motion", async () => {
    realMatchMedia = globalThis.matchMedia;
    globalThis.matchMedia = /** @type {typeof globalThis.matchMedia} */ (() => /** @type {MediaQueryList} */ ({
      matches: true, media: "(prefers-reduced-motion: reduce)", onchange: null,
      addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {}, dispatchEvent() { return false; },
    }));
    const el = await mount({ variant: "line", pull: 0, refreshing: true });
    assert.equal(el.hasAttribute("reduced"), true);
    const line = /** @type {HTMLElement} */ (el.querySelector(".lc-pull-indicator-line"));
    const dots = /** @type {HTMLElement} */ (el.querySelector(".lc-pull-indicator-dots"));
    assert.equal(getComputedStyle(dots).display, "none", "no travelling dots");
    assert.equal(getComputedStyle(line).animationName, "lc-pull-indicator-pulse");
    assert.equal(el.querySelectorAll(".lc-pull-indicator-dot").length, 5);
  });
});
