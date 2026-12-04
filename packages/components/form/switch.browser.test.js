import assert from "node:assert/strict";
import { afterEach, before, describe, it } from "node:test";
import View from "@lightstart/light";

const { default: switchDef } = await import("./switch.js");

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

/** @type {Element[]} */
const mounted = [];

/** @param {Record<string, string>} [attrs] */
const mount = async (attrs = {}) => {
  const el = /** @type {HTMLElement & { checked: boolean, $requestUpdate: () => Promise<unknown> }} */ (document.createElement("lc-switch"));
  for (const [name, value] of Object.entries(attrs)) el.setAttribute(name, value);
  document.body.append(el);
  mounted.push(el);
  await el.$requestUpdate();
  await tick();
  return el;
};

/** @param {Element} el @returns {HTMLInputElement} */
const nativeOf = (el) => {
  const input = el.querySelector("input.switch-native");
  if (!(input instanceof HTMLInputElement)) throw new Error("no native input");
  return input;
};

describe("lc-switch", () => {
  before(() => {
    if (!customElements.get("lc-switch")) View.define(switchDef);
  });

  afterEach(() => {
    for (const el of mounted.splice(0)) el.remove();
  });

  it("is a switch to assistive technology", async () => {
    const el = await mount();
    assert.equal(nativeOf(el).getAttribute("role"), "switch");
  });

  it("gives its native input the name and description its host is given", async () => {
    const el = await mount({ "aria-label": "Wi-Fi" });
    assert.equal(nativeOf(el).getAttribute("aria-label"), "Wi-Fi");
    el.setAttribute("aria-labelledby", "row-label");
    el.setAttribute("aria-describedby", "row-description");
    el.removeAttribute("aria-label");
    await tick();
    const input = nativeOf(el);
    assert.equal(input.getAttribute("aria-labelledby"), "row-label");
    assert.equal(input.getAttribute("aria-describedby"), "row-description");
    assert.equal(input.hasAttribute("aria-label"), false);
  });

  it("reports a change with its new state", async () => {
    const el = await mount();
    /** @type {unknown[]} */
    const seen = [];
    el.addEventListener("change", (event) => seen.push(/** @type {CustomEvent} */ (event).detail));
    nativeOf(el).click();
    await tick();
    assert.equal(el.checked, true);
    assert.deepEqual(seen, [{ checked: true }]);
  });
});
