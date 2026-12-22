import assert from "node:assert/strict";
import { afterEach, before, describe, it } from "node:test";
import View from "@lightstart/light";

const { default: audioDef } = await import("./audio.js");
const { default: iconDef } = await import("./icon.js");

/** @param {() => unknown} fn */
const until = async (fn, ms = 4000) => {
  for (const end = Date.now() + ms; Date.now() < end;) {
    if (fn()) return;
    await new Promise((next) => setTimeout(next, 10));
  }
  assert.fail(`timed out: ${fn}`);
};

/** A quiet recording this many seconds long, as a WAV. @param {number} seconds */
const recording = (seconds) => {
  const rate = 8000;
  const count = Math.round(seconds * rate);
  const bytes = new Uint8Array(44 + count).fill(128, 44);
  const view = new DataView(bytes.buffer);
  const word = (/** @type {number} */ at, /** @type {string} */ text) => [...text].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)));
  word(0, "RIFF");
  view.setUint32(4, 36 + count, true);
  word(8, "WAVEfmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, rate, true);
  view.setUint32(28, rate, true);
  view.setUint16(32, 1, true);
  view.setUint16(34, 8, true);
  word(36, "data");
  view.setUint32(40, count, true);
  return `data:audio/wav;base64,${btoa(String.fromCharCode(...bytes))}`;
};

/** @type {Element[]} */
const mounted = [];

/** @param {Record<string, unknown>} [props] */
const mount = async (props = {}) => {
  const el = /** @type {any} */ (document.createElement("lc-audio"));
  Object.assign(el, props);
  document.body.append(el);
  mounted.push(el);
  await until(() => el.querySelector("[part~=lc-audio-button]"));
  return el;
};

/** @param {Element} el @param {string} name */
const part = (el, name) => /** @type {any} */ (el.querySelector(`[part~=lc-audio-${name}]`));
/** @param {Element} el */
const press = (el) => part(el, "button").click();

describe("@lightstart/light - lc-audio", () => {
  before(async () => {
    if (!customElements.get("lc-icon")) View.define("lc-icon", iconDef);
    if (!customElements.get("lc-audio")) View.define("lc-audio", audioDef);
    const style = document.createElement("style");
    style.textContent = await (await fetch(new URL("./audio.css", import.meta.url))).text();
    document.head.append(style);
  });

  afterEach(() => {
    for (const el of mounted.splice(0)) el.remove();
  });

  it("shows its length and shape before the sound is there", async () => {
    const el = await mount({ duration: 75, levels: [1, 5, 10] });
    assert.equal(part(el, "time").textContent, "1:15");
    const bars = [...el.querySelectorAll("[part~=lc-audio-bar]")];
    assert.equal(bars.length, 32);
    assert.ok(bars[31].getBoundingClientRect().height > bars[0].getBoundingClientRect().height * 3, "the last bar is the loudest");
  });

  it("asks for a sound it has not got, once, and plays it when it comes", async () => {
    const el = await mount({ duration: 1 });
    let asked = 0;
    let played = 0;
    el.addEventListener("audio-need", () => { asked += 1; });
    el.addEventListener("audio-play", () => { played += 1; });
    press(el);
    el.state = "loading";
    await until(() => part(el, "spinner"));
    press(el);
    assert.equal(asked, 1);
    el.state = "";
    el.src = recording(1);
    await until(() => part(el, "button").dataset.state === "on");
    await until(() => played === 1);
    press(el);
    await until(() => part(el, "button").dataset.state === "off");
  });

  it("plays to its end, says so, and is ready at its start", async () => {
    const el = await mount({ src: recording(0.4) });
    let ended = 0;
    el.addEventListener("audio-end", () => { ended += 1; });
    press(el);
    await until(() => ended === 1);
    await until(() => part(el, "button").dataset.state === "off" && part(el, "seek").value === "0");
  });

  it("stops the one that plays when another starts", async () => {
    const one = await mount({ src: recording(3) });
    const two = await mount({ src: recording(3) });
    press(one);
    await until(() => part(one, "button").dataset.state === "on");
    press(two);
    await until(() => part(two, "button").dataset.state === "on" && part(one, "button").dataset.state === "off");
  });

  it("moves through the sound, before it plays too, and changes its speed", async () => {
    const el = await mount({ src: recording(3), duration: 3 });
    part(el, "seek").value = "2";
    part(el, "seek").dispatchEvent(new Event("input", { bubbles: true }));
    press(el);
    await until(() => part(el, "button").dataset.state === "on" && Number(part(el, "seek").value) >= 2);
    part(el, "rate").click();
    await until(() => part(el, "rate").textContent === "1.5×");
  });

  it("says when it cannot be played, and asks again on the next press", async () => {
    const broken = await mount({ src: "data:audio/ogg;base64,AAAA" });
    press(broken);
    await until(() => part(broken, "failed") !== null);
    const missing = await mount({ state: "failed" });
    let asked = 0;
    missing.addEventListener("audio-need", () => { asked += 1; });
    press(missing);
    assert.equal(asked, 1);
  });

  it("falls silent when it leaves the page", async () => {
    const el = await mount({ src: recording(3) });
    press(el);
    await until(() => part(el, "button").dataset.state === "on");
    const sound = el._sound;
    el.remove();
    await until(() => sound.paused);
  });
});
