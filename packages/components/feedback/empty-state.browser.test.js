import assert from "node:assert/strict";
import { after, afterEach, before, describe, it } from "node:test";
import View from "@lightstart/light";

const { default: emptyStateDef } = await import("./empty-state.js");

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

/** @type {Element[]} */
const mounted = [];

/**
 * @param {{ attrs?: Record<string, string>, vars?: Record<string, string> }} [init]
 */
const mount = async ({ attrs = {}, vars = {} } = {}) => {
  const wrap = document.createElement("div");
  for (const [name, value] of Object.entries(vars)) wrap.style.setProperty(name, value);
  const el = /** @type {HTMLElement & { $requestUpdate: () => Promise<unknown> }} */ (document.createElement("lc-empty-state"));
  for (const [name, value] of Object.entries(attrs)) el.setAttribute(name, value);
  wrap.append(el);
  document.body.append(wrap);
  mounted.push(wrap);
  await tick();
  await el.$requestUpdate();
  await tick();
  const root = /** @type {HTMLElement} */ (el.querySelector("[part~=lc-empty-state-root]"));
  const description = /** @type {HTMLElement} */ (el.querySelector("[part~=lc-empty-state-description]"));
  return { el, root, description };
};

describe("@lightstart/light - lc-empty-state", () => {
  /** @type {HTMLLinkElement | null} */
  let css = null;

  before(() => {
    if (!customElements.get("lc-empty-state")) View.define("lc-empty-state", emptyStateDef);
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = new URL("./empty-state.css", import.meta.url).href;
    document.head.append(link);
    css = link;
    return new Promise((resolve) => { link.onload = () => resolve(undefined); link.onerror = () => resolve(undefined); });
  });

  after(() => css?.remove());

  afterEach(async () => {
    for (const el of mounted.splice(0)) el.remove();
    await tick();
  });

  it("keeps its old alignment, centring and description by default", async () => {
    const { root, description } = await mount({ attrs: { title: "Nothing yet", description: "Start here." } });
    const style = getComputedStyle(description);

    assert.equal(getComputedStyle(root).alignItems, "center");
    assert.equal(getComputedStyle(root).textAlign, "center");
    assert.equal(style.opacity, "0.65");

    const old = await mount({
      attrs: { title: "Nothing yet", description: "Start here." },
      vars: {
        "--lc-empty-state-desc-max-width": "32ch",
        "--lc-empty-state-desc-line-height": "1.5",
      },
    });
    assert.equal(style.maxWidth, getComputedStyle(old.description).maxWidth);
    assert.equal(style.lineHeight, getComputedStyle(old.description).lineHeight);
  });

  it("dresses its alignment and description through its variables", async () => {
    const plain = await mount({ attrs: { title: "Nothing yet", description: "Start here." } });
    const changed = await mount({
      attrs: { title: "Nothing yet", description: "Start here." },
      vars: {
        "--lc-empty-state-align": "flex-end",
        "--lc-empty-state-text-align": "left",
        "--lc-empty-state-desc-opacity": "0.25",
        "--lc-empty-state-desc-max-width": "10ch",
        "--lc-empty-state-desc-line-height": "3",
      },
    });

    assert.equal(getComputedStyle(changed.root).alignItems, "flex-end");
    assert.equal(getComputedStyle(changed.root).textAlign, "left");
    const style = getComputedStyle(changed.description);
    assert.equal(style.opacity, "0.25");
    assert.notEqual(style.maxWidth, getComputedStyle(plain.description).maxWidth);
    assert.notEqual(style.lineHeight, getComputedStyle(plain.description).lineHeight);
  });
});
