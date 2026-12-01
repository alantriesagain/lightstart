import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import View from "@lightstart/light";
import selectDef from "./select.js";
import tagDef from "../display/tag.js";

const waitFor = async (predicate, label, timeout = 5000) => {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    if (predicate()) return;
    await new Promise((r) => setTimeout(r, 20));
  }
  throw new Error(`timed out waiting for ${label}`);
};

describe("lc-select inside a reset", () => {
  let el;

  before(async () => {
    if (!customElements.get("lc-select")) View.define("lc-select", selectDef);
    const sheet = document.createElement("link");
    sheet.rel = "stylesheet";
    sheet.href = new URL("./select.css", import.meta.url).href;
    const loaded = new Promise((resolve) => { sheet.onload = resolve; sheet.onerror = resolve; });
    document.head.append(sheet);
    await loaded;
    const reset = document.createElement("style");
    reset.textContent = "button, textarea, select { background: inherit; }";
    document.head.append(reset);
    el = document.createElement("lc-select");
    el.options = [{ value: "a", label: "A" }, { value: "b", label: "B" }];
    el.value = "a";
    el.style.cssText = "--lc-select-border-radius:9999px;--lc-select-background:rgb(255, 255, 255)";
    document.body.appendChild(el);
  });

  after(() => el.remove());

  it("keeps the control transparent, so a rounded wrapper stays rounded", async () => {
    await waitFor(() => el.querySelector(".select-wrapper select"), "the control");
    const wrapper = el.querySelector(".select-wrapper");
    const control = el.querySelector("select");
    assert.equal(getComputedStyle(wrapper).borderRadius, "9999px");
    assert.equal(getComputedStyle(wrapper).backgroundColor, "rgb(255, 255, 255)");
    assert.equal(getComputedStyle(control).backgroundColor, "rgba(0, 0, 0, 0)", "the control does not paint the wrapper's corners square");
  });
});

describe("lc-select typed into, many at once: the picks as tags", () => {
  let el;
  /** @type {unknown[]} */
  let changes;

  const field = () => /** @type {HTMLInputElement | null} */ (el.querySelector(".select-tags-input"));
  const type = (text) => {
    const input = /** @type {HTMLInputElement} */ (field());
    input.focus();
    input.value = text;
    input.dispatchEvent(new Event("input", { bubbles: true }));
  };
  const key = (name) => field()?.dispatchEvent(new KeyboardEvent("keydown", { key: name, bubbles: true }));
  const shown = () => [...el.querySelectorAll(".select-dropdown .select-option")].map((o) => /** @type {HTMLElement} */ (o).dataset.value);
  const tags = () => [...el.querySelectorAll(".select-tag")].map((t) => /** @type {HTMLElement} */ (t).dataset.value);

  before(async () => {
    if (!customElements.get("lc-tag")) View.define("lc-tag", tagDef);
    changes = [];
    el = document.createElement("lc-select");
    el.multiple = true;
    el.searchable = true;
    el.max = 2;
    el.label = "Languages";
    el.options = [
      { value: "af", label: "Afrikaans" },
      { value: "en", label: "English", leading: "E" },
      { value: "fr", label: "French", leading: "F" },
      { value: "fy", label: "Frisian" },
    ];
    el.addEventListener("change", (/** @type {CustomEvent} */ e) => changes.push(e.detail.value));
    document.body.appendChild(el);
    await waitFor(() => field(), "the field to type into");
  });

  after(() => el.remove());

  it("lists what starts with the letters first, and Enter makes the first a tag", async () => {
    type("fr");
    await waitFor(() => shown().length === 3, "three matches");
    assert.deepEqual(shown(), ["fr", "fy", "af"], "a word that starts with it comes before one that only contains it");
    key("Enter");
    await waitFor(() => tags().length === 1, "the tag");
    assert.deepEqual(tags(), ["fr"]);
    assert.deepEqual(el.value, ["fr"]);
    assert.deepEqual(changes.at(-1), ["fr"]);
    assert.equal(field()?.value, "", "the field empties for the next one");
    assert.equal(el.querySelector('.select-tag[data-value="fr"] .select-leading')?.textContent, "F", "the tag carries its mark");
    assert.equal(el.querySelector(".select-count")?.textContent, "1 of 2");
  });

  it("takes no more than max, and the field goes once it is full", async () => {
    type("eng");
    await waitFor(() => shown()[0] === "en", "English");
    key("Enter");
    await waitFor(() => tags().length === 2, "the second tag");
    assert.equal(field(), null);
    assert.equal(el.querySelector(".select-count")?.textContent, "2 of 2");
  });

  it("an x takes a tag off, and so does Backspace in an empty field", async () => {
    const close = el.querySelector('.select-tag[data-value="fr"]')?.querySelector("[part~=lc-tag-close]");
    /** @type {HTMLElement} */ (close).click();
    await waitFor(() => tags().length === 1, "one tag left");
    assert.deepEqual(el.value, ["en"]);
    await waitFor(() => field(), "the field back");
    key("Backspace");
    await waitFor(() => tags().length === 0, "no tags");
    assert.deepEqual(el.value, []);
  });
});

describe("lc-select typed into: keys on a closed list", () => {
  /** @param {HTMLElement} field @param {string} key */
  const press = (field, key) => {
    const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true });
    field.dispatchEvent(event);
    return event;
  };

  for (const [name, props, value] of [["searchable", {}, "v1"], ["tags", { multiple: true }, ["v1"]]])
    it(`${name}: an arrow key opens the list and chooses nothing, and Enter is left to the form`, async () => {
      const el = document.createElement("lc-select");
      Object.assign(el, { label: "Language", searchable: true, value, options: Array.from({ length: 5 }, (_, i) => ({ value: `v${i}`, label: `Option ${i}` })), ...props });
      document.body.appendChild(el);
      await waitFor(() => el.querySelector(".select-search-input"), "the field");
      const field = el.querySelector(".select-search-input");
      field.focus();
      await waitFor(() => el.querySelector(".select-dropdown"), "the list");

      press(field, "ArrowDown");
      press(field, "ArrowDown");
      press(field, "ArrowDown");
      await waitFor(() => el.querySelector(".highlighted")?.textContent.trim() === "Option 2", "the third option highlighted");
      press(field, "Escape");
      await waitFor(() => !el.querySelector(".select-dropdown"), "the list to close");

      const enter = press(field, "Enter");
      await new Promise((r) => setTimeout(r, 30));
      assert.deepEqual(el.value, value, "Enter on a closed list changes nothing");
      assert.equal(enter.defaultPrevented, false, "and is left to the form");
      assert.equal(el.querySelector(".select-dropdown"), null);

      const down = press(field, "ArrowDown");
      await waitFor(() => el.querySelector(".select-dropdown"), "ArrowDown to open the list");
      assert.equal(down.defaultPrevented, true);
      assert.equal(el.querySelector(".highlighted"), null, "opening chooses nothing, and the last highlight is gone");
      assert.deepEqual(el.value, value);

      press(field, "ArrowDown");
      await waitFor(() => el.querySelector(".highlighted"), "a highlight after the next ArrowDown");
      assert.equal(el.querySelector(".highlighted").textContent.trim(), "Option 0", "the walk starts from the top");
      el.remove();
    });
});

describe("lc-select with an option for the empty value", () => {
  /** @param {Record<string, unknown>} props */
  const mount = async (props) => {
    const el = /** @type {HTMLElement & { value: unknown }} */ (document.createElement("lc-select"));
    Object.assign(el, { placeholder: "Select...", ...props });
    document.body.append(el);
    await waitFor(() => el.querySelector("select"), "the control");
    return el;
  };
  /** @param {Element} el */
  const shown = (el) => /** @type {HTMLSelectElement} */ (el.querySelector("select")).selectedOptions[0]?.textContent?.trim();

  it("shows that option's label when nothing is chosen, where it showed the placeholder", async () => {
    const el = await mount({ options: [{ value: "", label: "No default" }, { value: "a", label: "A" }] });
    assert.equal(shown(el), "No default");
    assert.equal(el.querySelector("option[hidden]"), null, "no placeholder option is drawn");
    el.remove();
  });

  it("still shows the placeholder when no option has the empty value", async () => {
    const el = await mount({ options: [{ value: "a", label: "A" }, { value: "b", label: "B" }] });
    assert.equal(shown(el), "Select...");
    el.remove();
  });
});

describe("lc-select full width", () => {
  before(() => {
    if (!customElements.get("lc-select")) View.define("lc-select", selectDef);
    const sheet = document.createElement("link");
    sheet.rel = "stylesheet";
    sheet.href = new URL("./select.css", import.meta.url).href;
    document.head.append(sheet);
    return new Promise((resolve) => { sheet.onload = () => resolve(undefined); sheet.onerror = () => resolve(undefined); });
  });

  /** @param {number} width @param {(el: HTMLElement & { fullWidth: boolean }) => void} [setup] */
  const mountIn = async (width, setup) => {
    const el = /** @type {HTMLElement & { fullWidth: boolean, $requestUpdate: () => Promise<unknown> }} */ (document.createElement("lc-select"));
    el.options = [{ value: "a", label: "A" }];
    setup?.(el);
    const host = document.createElement("div");
    host.style.width = `${width}px`;
    host.append(el);
    document.body.append(host);
    await new Promise((r) => setTimeout(r, 0));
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

  it("keeps its own width without it", async () => {
    const { el, host } = await mountIn(600);
    assert.equal(getComputedStyle(el).display, "inline-block");
    assert.ok(el.getBoundingClientRect().width < 600, `measured ${el.getBoundingClientRect().width}`);
    host.remove();
  });
});

describe("lc-select with tags inside a form", () => {
  it("draws no submit button, so the form's Enter cannot take a tag off", async () => {
    const form = document.createElement("form");
    const el = document.createElement("lc-select");
    Object.assign(el, { label: "Languages", searchable: true, multiple: true, value: ["v1", "v3"], options: Array.from({ length: 5 }, (_, i) => ({ value: `v${i}`, label: `Option ${i}` })) });
    form.append(el);
    document.body.append(form);
    await waitFor(() => el.querySelectorAll(".tag-close").length === 2, "two tags with a close button");
    const closes = [...el.querySelectorAll(".tag-close")];
    assert.equal(JSON.stringify(closes.map((button) => button.type)), JSON.stringify(["button", "button"]));
    assert.equal([...form.elements].some((control) => control.type === "submit"), false, "the form has no default button of the component's making");
    form.remove();
  });
});
