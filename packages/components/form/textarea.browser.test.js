import assert from "node:assert/strict";
import { afterEach, before, describe, it } from "node:test";
import View from "@lightstart/light";
import textareaDef from "./textarea.js";

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

/** @type {Element[]} */
const mounted = [];

/**
 * @param {Record<string, string>} [attrs]
 * @returns {Promise<HTMLElement & { $requestUpdate: () => Promise<unknown> }>}
 */
const mountEl = async (attrs = {}) => {
  const el = /** @type {HTMLElement & { $requestUpdate: () => Promise<unknown> }} */ (document.createElement("lc-textarea"));
  for (const [name, value] of Object.entries(attrs)) el.setAttribute(name, value);
  document.body.append(el);
  mounted.push(el);
  await tick();
  await el.$requestUpdate();
  return el;
};

/** @param {Record<string, string>} [attrs] */
const mount = async (attrs = {}) => /** @type {HTMLTextAreaElement} */ ((await mountEl(attrs)).querySelector("textarea"));

describe("lc-textarea", () => {
  before(() => {
    if (!customElements.get("lc-textarea")) View.define("lc-textarea", textareaDef);
    const sheet = document.createElement("link");
    sheet.rel = "stylesheet";
    sheet.href = new URL("./textarea.css", import.meta.url).href;
    document.head.append(sheet);
    return new Promise((resolve) => { sheet.onload = () => resolve(undefined); sheet.onerror = () => resolve(undefined); });
  });

  afterEach(async () => {
    for (const el of mounted.splice(0)) el.remove();
    await tick();
  });

  it("hands maxlength and minlength to its field, so the browser enforces them", async () => {
    const field = await mount({ maxlength: "200", minlength: "10" });
    assert.equal(field.maxLength, 200);
    assert.equal(field.minLength, 10);
  });

  it("hands autocomplete and autocapitalize to its field", async () => {
    const field = await mount({ autocomplete: "street-address", autocapitalize: "sentences" });
    assert.equal(field.getAttribute("autocomplete"), "street-address");
    assert.equal(field.getAttribute("autocapitalize"), "sentences");
  });

  it("sets no limit and no autofill hint when none is given", async () => {
    const field = await mount();
    for (const name of ["maxlength", "minlength", "autocomplete", "autocapitalize"]) assert.equal(field.hasAttribute(name), false, name);
  });
});

describe("lc-textarea full width", () => {
  /** @param {number} width @param {(el: HTMLElement & { fullWidth: boolean }) => void} [setup] */
  const mountIn = async (width, setup) => {
    const el = /** @type {HTMLElement & { fullWidth: boolean, $requestUpdate: () => Promise<unknown> }} */ (document.createElement("lc-textarea"));
    setup?.(el);
    const host = document.createElement("div");
    host.style.width = `${width}px`;
    host.append(el);
    document.body.append(host);
    mounted.push(host);
    await tick();
    await el.$requestUpdate();
    return el;
  };

  it("fills its container when fullWidth is set", async () => {
    const el = await mountIn(600, (e) => { e.fullWidth = true; });
    assert.ok(el.hasAttribute("full-width"), "the prop reflects as full-width");
    assert.equal(getComputedStyle(el).display, "block");
    assert.ok(Math.abs(el.getBoundingClientRect().width - 600) <= 1, `measured ${el.getBoundingClientRect().width}`);
  });

  it("keeps its own display without it", async () => {
    const el = await mountIn(600);
    assert.equal(getComputedStyle(el).display, "inline-block");
  });
});
