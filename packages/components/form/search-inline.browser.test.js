/**
 * `<lc-search inline>`: the results live in the flow instead of a dropdown,
 * they stay while there is a query, and a click outside does not hide them.
 */
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import View from "@lightstart/light";
import searchDef from "@lightstart/components/form/search.js";
import modalDef from "@lightstart/components/overlay/modal.js";

const define = (tag, definition) => {
  if (!customElements.get(tag)) View.define(tag, definition);
};
const rendered = (el) => el.$requestUpdate() ?? Promise.resolve();

describe("lc-search inline", () => {
  /** @type {any} */
  let el;

  before(async () => {
    define("lc-search", searchDef);
    el = document.createElement("lc-search");
    el.inline = true;
    el.docs = [{ id: "a", group: "Pages", title: "Alpha" }, { id: "b", group: "Pages", title: "Beta" }];
    document.body.appendChild(el);
    await rendered(el);
  });

  after(() => el.remove());

  it("lists matches in the flow as soon as there is a query", async () => {
    assert.equal(el.querySelector(".search-dropdown"), null);
    el.query = "al";
    await rendered(el);
    const panel = el.querySelector(".search-dropdown");
    assert.ok(panel, "the panel is rendered");
    assert.equal(getComputedStyle(panel).position, "static");
    assert.equal(panel.textContent.includes("Alpha"), true);
  });

  it("keeps the panel through a click outside", async () => {
    el.onClickOutside();
    await rendered(el);
    assert.ok(el.querySelector(".search-dropdown"));
  });
});

describe("lc-search inline inside a modal dialog", () => {
  /** @type {any} */
  let modal;
  /** @type {any} */
  let search;

  before(async () => {
    define("lc-search", searchDef);
    define("lc-modal", modalDef);
    modal = document.createElement("lc-modal");
    search = document.createElement("lc-search");
    search.inline = true;
    search.docs = [{ id: "a", group: "Pages", title: "Alpha" }, { id: "b", group: "Pages", title: "Beta" }];
    modal.append(search);
    document.body.append(modal);
    await rendered(modal);
    modal.showModal();
    await rendered(modal);
  });

  after(() => modal.remove());

  it("lets Escape reach the dialog when typing leaves no list of its own to close", async () => {
    const dialog = /** @type {HTMLDialogElement} */ (modal.dialog);
    assert.equal(dialog.open, true, "the modal is open around the search");
    const closeOnEscape = (/** @type {KeyboardEvent} */ e) => {
      if (e.key === "Escape") modal.close();
    };
    dialog.addEventListener("keydown", closeOnEscape);

    const input = /** @type {HTMLInputElement} */ (search.querySelector("input"));
    input.value = "al";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    await rendered(search);
    assert.equal(search.open, false, "an inline list is not an overlay layer by itself");

    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    await rendered(modal);
    dialog.removeEventListener("keydown", closeOnEscape);
    assert.equal(modal.open, false, "the dialog around it takes the Escape and closes");
  });
});
