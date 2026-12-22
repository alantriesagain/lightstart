import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import View, { defineComponent } from "@lightstart/light";
import { html } from "@lightstart/light/html";

const wait = (ms) => new Promise((next) => setTimeout(next, ms));
const { requestAnimationFrame: frames, cancelAnimationFrame: cancels } = globalThis;

let drawn = 0;
View.define("late-frame", defineComponent({
  tag: "late-frame",
  props: { count: 0 },
  render() {
    drawn += 1;
    return html`<b>${this.count}</b>`;
  },
}));

describe("a page that calls itself visible and gets no frame", () => {
  afterEach(() => {
    globalThis.requestAnimationFrame = frames;
    globalThis.cancelAnimationFrame = cancels;
    for (const one of document.querySelectorAll("late-frame")) one.remove();
  });

  it("draws anyway, and once, when the frame comes later", async () => {
    const el = /** @type {HTMLElement & { count: number }} */ (document.createElement("late-frame"));
    document.body.append(el);
    await wait(50);
    /** @type {Map<number, FrameRequestCallback>} */
    const held = new Map();
    let ids = 0;
    globalThis.requestAnimationFrame = (run) => {
      held.set(ids += 1, run);
      return ids;
    };
    globalThis.cancelAnimationFrame = (id) => { held.delete(id); };
    el.count = 7;
    drawn = 0;
    await wait(400);
    assert.equal(el.querySelector("b")?.textContent, "7");
    for (const run of [...held.values()]) run(0);
    await wait(50);
    assert.equal(drawn, 1);
  });

  it("still draws with the frame when there is one", async () => {
    const el = /** @type {HTMLElement & { count: number }} */ (document.createElement("late-frame"));
    document.body.append(el);
    await wait(50);
    el.count = 3;
    const asked = performance.now();
    while (el.querySelector("b")?.textContent !== "3" && performance.now() - asked < 1000) await wait(1);
    assert.ok(performance.now() - asked < 200, "it did not wait for the late one");
  });
});
