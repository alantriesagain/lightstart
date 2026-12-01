import assert from "node:assert/strict";
import { afterEach, before, describe, it } from "node:test";
import View from "@lightstart/light";

const { default: linkDef } = await import("./link.js");
const { default: buttonDef } = await import("./button.js");

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

/** @type {Element[]} */
const mounted = [];

const mount = (/** @type {Element} */ el) => {
  document.body.append(el);
  mounted.push(el);
  return el;
};

const button = async (/** @type {Record<string, string>} */ attrs = {}) => {
  const el = /** @type {any} */ (document.createElement("lc-button"));
  for (const [name, value] of Object.entries(attrs)) el.setAttribute(name, value);
  mount(el);
  await el.$requestUpdate();
  return el;
};

const anchorOf = (/** @type {any} */ el) => el.querySelector("[part~=lc-link-anchor]");

describe("@lightstart/light - lc-button inherits lc-link's click wiring", () => {
  before(() => {
    View.define("lc-link", linkDef);
    View.define("lc-button", buttonDef);
  });

  afterEach(async () => {
    for (const el of mounted.splice(0)) el.remove();
    await tick();
  });

  it("submits the form it sits in", async () => {
    const form = /** @type {HTMLFormElement} */ (mount(document.createElement("form")));
    let submitted = 0;
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      submitted++;
    });
    const el = /** @type {any} */ (document.createElement("lc-button"));
    el.setAttribute("type", "submit");
    form.append(el);
    await el.$requestUpdate();

    anchorOf(el).click();
    assert.equal(submitted, 1);
  });

  it("is a real submit button, so the form can submit implicitly from an input", async () => {
    const form = /** @type {HTMLFormElement} */ (mount(document.createElement("form")));
    for (const name of ["one", "two"]) {
      const input = document.createElement("input");
      input.type = "text";
      input.name = name;
      form.append(input);
    }
    const el = /** @type {any} */ (document.createElement("lc-button"));
    el.setAttribute("type", "submit");
    form.append(el);
    await el.$requestUpdate();

    const anchor = anchorOf(el);
    assert.equal(anchor.type, "submit", "the inner button carries the real type");
    assert.equal(form.querySelector("button[type=submit]"), anchor, "the form has a real submit button, which is what Enter-key submission drives");
  });

  it("names the pressed button as the submit event's submitter", async () => {
    const form = /** @type {HTMLFormElement} */ (mount(document.createElement("form")));
    /** @type {Event | null} */
    let seen = null;
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      seen = e;
    });
    const el = /** @type {any} */ (document.createElement("lc-button"));
    el.setAttribute("type", "submit");
    form.append(el);
    await el.$requestUpdate();

    const anchor = anchorOf(el);
    anchor.click();
    assert.equal(/** @type {any} */ (seen).submitter, anchor);
  });

  it("renders a reset button with the platform's reset type", async () => {
    const el = await button({ type: "reset" });
    assert.equal(anchorOf(el).type, "reset");
  });

  it("cancels a native submit when confirmation is declined", async () => {
    const form = /** @type {HTMLFormElement} */ (mount(document.createElement("form")));
    let submitted = 0;
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      submitted++;
    });
    const el = /** @type {any} */ (document.createElement("lc-button"));
    el.setAttribute("type", "submit");
    el.setAttribute("confirmation", "Sure?");
    form.append(el);
    await el.$requestUpdate();

    const original = globalThis.confirm;
    globalThis.confirm = () => false;
    try {
      anchorOf(el).click();
    } finally {
      globalThis.confirm = original;
    }

    assert.equal(submitted, 0, "a declined confirmation prevents the native submit");
  });

  it("drives a popovertarget through the overlay's trigger protocol", async () => {
    const target = mount(document.createElement("div"));
    target.id = "menu";
    const triggers = [];
    /** @type {any} */ (target).toggle = (trigger) => triggers.push(trigger);

    const el = await button({ popovertarget: "menu" });
    anchorOf(el).click();
    assert.deepEqual(triggers, [el], "the lc-button itself is the trigger the overlay anchors to");
  });

  it("honours popovertargetaction", async () => {
    const target = mount(document.createElement("div"));
    target.id = "panel";
    const calls = [];
    Object.assign(/** @type {any} */ (target), {
      toggle: () => calls.push("toggle"),
      _open: () => calls.push("open"),
      _close: () => calls.push("close"),
    });

    const show = await button({ popovertarget: "panel", popovertargetaction: "show" });
    anchorOf(show).click();
    const hide = await button({ popovertarget: "panel", popovertargetaction: "hide" });
    anchorOf(hide).click();
    assert.deepEqual(calls, ["open", "close"]);
  });

  it("exposes click() so an agent driving the page reaches the anchor", async () => {
    const el = await button({ popovertarget: "absent" });
    assert.equal(typeof el.click, "function");

    let reached = 0;
    anchorOf(el).addEventListener("click", () => reached++);
    el.click();
    assert.equal(reached, 1);
  });

  it("is a button when it has no href, and a link when it has one", async () => {
    const plain = await button();
    assert.equal(anchorOf(plain).tagName, "BUTTON", "nothing to navigate to, so nothing announces as a link");
    assert.equal(anchorOf(plain).type, "button", "and it never submits the form it sits in by accident");

    const linked = await button({ href: "/somewhere" });
    assert.equal(anchorOf(linked).tagName, "A");
  });

  it("takes the disabled attribute the platform understands", async () => {
    const el = await button({ disabled: "" });
    const anchor = anchorOf(el);
    assert.equal(anchor.disabled, true, "a real button is disabled, not painted disabled");

    let clicks = 0;
    el.addEventListener("click", () => clicks++);
    anchor.click();
    assert.equal(clicks, 0);
  });

  it("carries the DOM's click from the moment it exists", () => {
    const el = /** @type {any} */ (document.createElement("lc-button"));
    mount(el);
    assert.equal(typeof el.click, "function", "before the first render, with no property shadowing it");
  });

  it("delivers a host click to a @click listener exactly once", async () => {
    const el = await button();
    let clicks = 0;
    el.addEventListener("click", () => clicks++);

    el.click();
    await tick();
    assert.equal(clicks, 1, "forwarding to the anchor must not deliver the same click twice");
  });

  it("does not swallow a click a consumer bound on the host", async () => {
    const el = await button();
    let clicks = 0;
    el.addEventListener("click", () => clicks++);

    anchorOf(el).click();
    assert.equal(clicks, 1, "the shadow click still composes out to the host");
  });

  it("keeps a variant button's label colour over its hover fill", async () => {
    const [linkCss, buttonCss] = await Promise.all([
      fetch(new URL("./link.css", import.meta.url)).then((response) => response.text()),
      fetch(new URL("./button.css", import.meta.url)).then((response) => response.text()),
    ]);
    const style = document.createElement("style");
    style.textContent = `
      :root {
        --color-primary: #0a7a6a;
        --color-primary-dark: #075a4e;
        --color-primary-darker: #043a32;
        --color-secondary: #7a4a0a;
        --color-secondary-dark: #5a3607;
        --color-secondary-darker: #3a2204;
        --text-color: #131711;
      }
      * { transition: none !important; }
      ${linkCss.replaceAll(":hover", "[data-test-hover]")}
      ${buttonCss.replaceAll(":hover", "[data-test-hover]")}
    `;
    document.head.append(style);
    try {
      for (const variant of ["primary", "secondary"]) {
        const el = await button({ variant });
        const anchor = anchorOf(el);
        const normal = getComputedStyle(anchor).color;
        el.setAttribute("data-test-hover", "");
        anchor.setAttribute("data-test-hover", "");
        const hovered = getComputedStyle(anchor).color;
        const fill = getComputedStyle(el).backgroundColor;
        assert.equal(hovered, normal, `${variant}: the label keeps its colour on hover`);
        assert.notEqual(hovered, fill, `${variant}: the label does not take the hover fill's colour`);
        el.removeAttribute("data-test-hover");
        anchor.removeAttribute("data-test-hover");
        el.remove();
        mounted.splice(mounted.indexOf(el), 1);
      }
    } finally {
      style.remove();
    }
  });
});
