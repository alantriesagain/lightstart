import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import View from "@lightstart/light";
import checkboxDef from "./checkbox.js";

const themeHref = new URL("../node_modules/@lightstart/light/theme/theme.css", import.meta.url).href;
const checkboxHref = new URL("./checkbox.css", import.meta.url).href;

const styles = document.createElement("style");
styles.textContent = [
  "@layer light, light-components;",
  `@import url(${JSON.stringify(themeHref)});`,
  `@import url(${JSON.stringify(checkboxHref)}) layer(light-components);`,
].join("\n");

const waitFor = async (predicate, label, timeout = 5000) => {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    if (predicate()) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error(`timed out waiting for ${label}`);
};

const mountCheckbox = async () => {
  const el = document.createElement("lc-checkbox");
  el.style.setProperty("--color-primary", "rgb(1, 2, 3)");
  el.style.setProperty("--color-surface", "rgb(4, 5, 6)");
  document.body.append(el);
  await el.$requestUpdate();
  return el;
};

describe("the components cascade layer", () => {
  before(() => {
    if (!customElements.get("lc-checkbox")) View.define("lc-checkbox", checkboxDef);
    document.head.append(styles);
  });

  after(() => styles.remove());

  it("keeps a component rule over the theme's element rule", async () => {
    const el = await mountCheckbox();
    const input = el.querySelector("input.checkbox");
    try {
      await waitFor(() => getComputedStyle(input).borderTopWidth === "2px", "the component's border");
      assert.equal(getComputedStyle(input).borderTopStyle, "solid");
      assert.equal(getComputedStyle(input).borderTopColor, "rgb(1, 2, 3)");
      assert.equal(getComputedStyle(input).backgroundColor, "rgb(4, 5, 6)");
    } finally {
      el.remove();
    }
  });

  it("lets an unlayered app rule beat a heavier component rule", async () => {
    const app = document.createElement("style");
    app.textContent = "lc-checkbox input { border-top-width: 7px; background-color: rgb(7, 8, 9); }";
    document.head.append(app);
    const el = await mountCheckbox();
    const input = el.querySelector("input.checkbox");
    try {
      await waitFor(() => getComputedStyle(input).borderTopWidth === "7px", "the app's border");
      assert.equal(getComputedStyle(input).backgroundColor, "rgb(7, 8, 9)");
    } finally {
      el.remove();
      app.remove();
    }
  });
});
