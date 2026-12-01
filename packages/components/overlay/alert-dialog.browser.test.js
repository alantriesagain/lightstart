import assert from "node:assert/strict";
import { afterEach, before, describe, it } from "node:test";
import View from "@lightstart/light";

const { default: alertDialogDef } = await import("./alert-dialog.js");

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

/** @type {Element[]} */
const mounted = [];

/** @param {Record<string, string>} attrs @param {string[]} [seen] */
const mount = async (attrs, seen = []) => {
  const host = /** @type {HTMLElement & { open: boolean, show(): void, close(): void, $requestUpdate(): Promise<void> }} */ (
    document.createElement("lc-alert-dialog")
  );
  for (const [name, value] of Object.entries(attrs)) host.setAttribute(name, value);
  for (const type of ["open", "close", "confirm", "cancel"]) host.addEventListener(type, () => seen.push(type));
  document.body.append(host);
  mounted.push(host);
  await tick();
  await host.$requestUpdate();
  return { host, dialog: /** @type {HTMLDialogElement} */ (host.querySelector("dialog")) };
};

describe("@lightstart/light - lc-alert-dialog", () => {
  before(() => {
    if (!customElements.get("lc-alert-dialog")) View.define("lc-alert-dialog", alertDialogDef);
  });

  afterEach(async () => {
    for (const el of mounted.splice(0)) el.remove();
    await tick();
  });

  it("emits open once on show() and close once on close()", async () => {
    const seen = [];
    const { host, dialog } = await mount({ title: "Saved" }, seen);
    host.show();
    await host.$requestUpdate();
    assert.equal(dialog.open, true);
    assert.deepEqual(seen, ["open"]);
    host.close();
    await host.$requestUpdate();
    assert.equal(dialog.open, false);
    assert.deepEqual(seen, ["open", "close"]);
  });

  it("emits close then confirm once on the confirm button", async () => {
    const seen = [];
    const { host } = await mount({ title: "Delete?", "show-cancel": "" }, seen);
    host.show();
    await host.$requestUpdate();
    seen.length = 0;
    /** @type {HTMLButtonElement} */ (host.querySelector(".confirm")).click();
    await host.$requestUpdate();
    assert.deepEqual(seen, ["close", "confirm"]);
  });

  it("emits close then cancel once on Escape and on the cancel button", async () => {
    const seen = [];
    const { host, dialog } = await mount({ title: "Leave?", "show-cancel": "" }, seen);
    host.show();
    await host.$requestUpdate();
    seen.length = 0;
    dialog.dispatchEvent(new Event("cancel", { cancelable: true }));
    await host.$requestUpdate();
    assert.deepEqual(seen, ["close", "cancel"]);

    seen.length = 0;
    host.show();
    await host.$requestUpdate();
    seen.length = 0;
    /** @type {HTMLButtonElement} */ (host.querySelector(".cancel")).click();
    await host.$requestUpdate();
    assert.deepEqual(seen, ["close", "cancel"]);
  });

  it("opens and closes once through the open property", async () => {
    const seen = [];
    const { host, dialog } = await mount({ title: "Saved" }, seen);
    host.open = true;
    await host.$requestUpdate();
    assert.equal(dialog.open, true);
    host.open = false;
    await host.$requestUpdate();
    assert.equal(dialog.open, false);
    assert.deepEqual(seen, ["open", "close"]);
  });
});
