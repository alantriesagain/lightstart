import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import T from "@lightstart/light/types";
import View, { defineComponent } from "@lightstart/light";
import { withKeyTap } from "./key-tap.js";

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

let seq = 0;

/** @param {Parameters<typeof withKeyTap>[0]} options */
const defineHost = (options) => {
  const tag = `key-host-${++seq}`;
  View.define(tag, defineComponent({
    mixins: [withKeyTap(options)],
    tag,
    props: {
      open: true,
      log: /** @type {import("../types.ts").Prop<string[]>} */ (T.object({ reactive: false, defaultValue: null })),
    },
    connected() {
      this.log = [];
    },
    /** @param {KeyboardEvent} e */
    onKeyTap(e) {
      this.log.push(e.type);
    },
  }));
  return tag;
};

/** @type {Element[]} */
const mounted = [];

/** @param {string} tag */
const mount = async (tag) => {
  const host = /** @type {any} */ (document.createElement(tag));
  document.body.append(host);
  mounted.push(host);
  await tick();
  return host;
};

/** @param {string} key @param {{ repeat?: boolean }} [init] */
const down = (key, { repeat = false } = {}) =>
  document.dispatchEvent(new KeyboardEvent("keydown", { key, repeat, bubbles: true, composed: true, cancelable: true }));

/** @param {string} key @param {{ repeat?: boolean }} [init] */
const up = (key, { repeat = false } = {}) =>
  document.dispatchEvent(new KeyboardEvent("keyup", { key, repeat, bubbles: true, composed: true, cancelable: true }));

describe("@lightstart/light - withKeyTap", () => {
  afterEach(async () => {
    for (const el of mounted.splice(0)) el.remove();
    await tick();
  });

  it("calls the host when the key goes down and up alone", async () => {
    const host = await mount(defineHost({ key: "Meta" }));

    down("Meta");
    up("Meta");

    assert.deepEqual(host.log, ["keyup"]);
  });

  it("does not call the host when another key went down between", async () => {
    const host = await mount(defineHost({ key: "Meta" }));

    down("Meta");
    down("l");
    up("l");
    up("Meta");

    assert.deepEqual(host.log, []);
  });

  it("counts a repeated keydown as one tap", async () => {
    const host = await mount(defineHost({ key: "Meta" }));

    down("Meta");
    down("Meta", { repeat: true });
    down("Meta", { repeat: true });
    up("Meta");

    assert.deepEqual(host.log, ["keyup"]);
  });

  it("reads its gate at keyup", async () => {
    const host = await mount(defineHost({ key: "Meta", enabled: "open" }));
    host.open = false;
    await host.$requestUpdate();

    down("Meta");
    up("Meta");
    assert.deepEqual(host.log, []);

    host.open = true;
    await host.$requestUpdate();
    down("Meta");
    up("Meta");
    assert.deepEqual(host.log, ["keyup"]);
  });

  it("stops answering once the host is removed", async () => {
    const host = await mount(defineHost({ key: "Meta" }));
    host.remove();
    await tick();

    down("Meta");
    up("Meta");
    assert.deepEqual(host.log, []);
  });
});
