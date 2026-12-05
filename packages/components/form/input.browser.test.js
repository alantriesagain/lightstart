import assert from "node:assert/strict";
import { afterEach, before, describe, it } from "node:test";
import View from "@lightstart/light";

const { default: inputDef } = await import("./input.js");

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

/** @type {Element[]} */
const mounted = [];

/** @param {Record<string, string>} [attrs] */
const mount = async (attrs = {}) => {
  const el = /** @type {HTMLElement & { value: string, ariaLabel: string, $requestUpdate: () => Promise<unknown> }} */ (document.createElement("lc-input"));
  for (const [name, value] of Object.entries(attrs)) el.setAttribute(name, value);
  document.body.append(el);
  mounted.push(el);
  await tick();
  await el.$requestUpdate();
  return el;
};

/** @param {Element} el */
const field = (el) => /** @type {HTMLInputElement} */ (el.querySelector("input.input"));

/** @param {Element} el @param {string} text */
const type = (el, text) => {
  field(el).value = text;
  field(el).dispatchEvent(new Event("input", { bubbles: true }));
};

describe("@lightstart/light - lc-input", () => {
  before(() => {
    if (!customElements.get("lc-input")) View.define("lc-input", inputDef);
  });

  afterEach(async () => {
    for (const el of mounted.splice(0)) el.remove();
    await tick();
  });

  it("draws a prefix inside the field and keeps it out of the value", async () => {
    const el = await mount({ prefix: "@" });
    assert.equal(el.querySelector(".input-prefix")?.textContent, "@");
    type(el, "alanleal");
    assert.equal(el.value, "alanleal");
    const plain = await mount();
    assert.equal(plain.querySelector(".input-prefix"), null, "no prefix, no wrapper");
  });

  it("reports what is typed and emits input with it", async () => {
    const el = await mount({ placeholder: "Add a rule" });
    /** @type {string[]} */
    const seen = [];
    el.addEventListener("input", (e) => seen.push(/** @type {CustomEvent<{ value: string }>} */ (e).detail.value));
    type(el, "Quote prices in BRL.");
    assert.equal(el.value, "Quote prices in BRL.");
    assert.deepEqual(seen, ["Quote prices in BRL."]);
  });

  it("clears the field when the owner resets the value it typed", async () => {
    const el = await mount();
    type(el, "Name the place.");
    await el.$requestUpdate();
    el.value = "";
    await el.$requestUpdate();
    assert.equal(field(el).value, "", "a property binding reaches a field the user has typed in, an attribute would not");
    el.value = "Again";
    await el.$requestUpdate();
    assert.equal(field(el).value, "Again");
  });
});

describe("@lightstart/light - lc-input full width", () => {
  before(() => {
    if (!customElements.get("lc-input")) View.define("lc-input", inputDef);
    const sheet = document.createElement("link");
    sheet.rel = "stylesheet";
    sheet.href = new URL("./input.css", import.meta.url).href;
    document.head.append(sheet);
    return new Promise((resolve) => { sheet.onload = () => resolve(undefined); sheet.onerror = () => resolve(undefined); });
  });

  /** @param {number} width @param {(el: HTMLElement & { fullWidth: boolean }) => void} [setup] */
  const mountIn = async (width, setup) => {
    const el = /** @type {HTMLElement & { fullWidth: boolean, $requestUpdate: () => Promise<unknown> }} */ (document.createElement("lc-input"));
    setup?.(el);
    const host = document.createElement("div");
    host.style.width = `${width}px`;
    host.append(el);
    document.body.append(host);
    await tick();
    await el.$requestUpdate();
    return { el, host };
  };

  it("fills its container when fullWidth is set", async () => {
    const { el, host } = await mountIn(600, (e) => { e.fullWidth = true; });
    assert.ok(el.hasAttribute("full-width"), "the prop reflects as full-width");
    assert.equal(getComputedStyle(el).display, "block");
    assert.ok(Math.abs(el.getBoundingClientRect().width - 600) <= 1, `measured ${el.getBoundingClientRect().width}`);
    host.remove();
  });

  it("fills its container from the full-width attribute", async () => {
    const { el, host } = await mountIn(600, (e) => e.setAttribute("full-width", ""));
    assert.equal(el.fullWidth, true);
    assert.ok(Math.abs(el.getBoundingClientRect().width - 600) <= 1, `measured ${el.getBoundingClientRect().width}`);
    host.remove();
  });

  it("keeps its own width without it", async () => {
    const { el, host } = await mountIn(600);
    assert.equal(getComputedStyle(el).display, "inline-block");
    assert.ok(el.getBoundingClientRect().width < 600, `measured ${el.getBoundingClientRect().width}`);
    host.remove();
  });
});

describe("@lightstart/light - lc-input autofill attributes", () => {
  before(() => {
    if (!customElements.get("lc-input")) View.define("lc-input", inputDef);
  });

  it("hands autocomplete and autocapitalize to its field, where the browser reads them", async () => {
    const el = await mount({ type: "password", autocomplete: "new-password", autocapitalize: "characters" });
    assert.equal(field(el).getAttribute("autocomplete"), "new-password");
    assert.equal(field(el).getAttribute("autocapitalize"), "characters");
  });

  it("leaves both off its field when neither is set", async () => {
    const el = await mount({ label: "Username" });
    assert.equal(field(el).hasAttribute("autocomplete"), false);
    assert.equal(field(el).hasAttribute("autocapitalize"), false);
  });
});

describe("@lightstart/light - lc-input aria label", () => {
  before(() => {
    if (!customElements.get("lc-input")) View.define("lc-input", inputDef);
  });

  it("names the field from the host's aria-label attribute", async () => {
    const el = await mount({ "aria-label": "Title" });
    assert.equal(field(el).getAttribute("aria-label"), "Title");
  });

  it("names the field from the ariaLabel property", async () => {
    const el = await mount();
    el.ariaLabel = "Title";
    await el.$requestUpdate();
    assert.equal(field(el).getAttribute("aria-label"), "Title");
  });

  it("leaves the field unnamed without one", async () => {
    const el = await mount();
    assert.equal(field(el).hasAttribute("aria-label"), false);
  });

  it("carries a property set after the field was drawn", async () => {
    const el = await mount();
    el.ariaLabel = "Title";
    await el.$requestUpdate();
    assert.equal(field(el).getAttribute("aria-label"), "Title");
  });
});
