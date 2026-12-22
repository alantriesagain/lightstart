import assert from "node:assert/strict";
import { afterEach, before, describe, it } from "node:test";
import View from "@lightstart/light";

const { default: messageDef } = await import("./message.js");
const { default: iconDef } = await import("./icon.js");

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

/** @param {string[]} names */
const loadStyles = async (...names) => {
  const css = (await Promise.all(names.map(async (name) =>
    (await fetch(new URL(`./${name}.css`, import.meta.url))).text()))).join("\n");
  const style = document.createElement("style");
  style.textContent = css;
  document.head.append(style);
  await tick();
};

/** @type {Element[]} */
const mounted = [];

/** @param {Record<string, string>} [props] */
const mount = async (props = {}) => {
  const el = /** @type {any} */ (document.createElement("lc-message"));
  for (const [name, value] of Object.entries(props)) el.setAttribute(name, value);
  document.body.append(el);
  mounted.push(el);
  await tick();
  await el.$requestUpdate();
  return el;
};

describe("@lightstart/light - lc-message", () => {
  before(async () => {
    if (!customElements.get("lc-icon")) View.define("lc-icon", iconDef);
    if (!customElements.get("lc-message")) View.define("lc-message", messageDef);
    await loadStyles("message", "icon");
  });

  afterEach(async () => {
    for (const el of mounted.splice(0)) el.remove();
    await tick();
  });

  it("draws its text beside a photo and a reaction written with space around them", async () => {
    const el = document.createElement("lc-message");
    el.setAttribute("text", "At the beach");
    el.innerHTML = "\n  <img slot=\"media\" alt=\"Photo\">\n  <span slot=\"reactions\">🔥</span>\n";
    document.body.append(el);
    await new Promise((resolve) => setTimeout(resolve, 20));
    const text = el.querySelector("[part~=lc-message-text]");
    assert.equal(text?.textContent, "At the beach");
    assert.ok(text.getBoundingClientRect().height < 40, "one line of text is one line tall");
    assert.equal(el.querySelector("[part~=lc-message-content]").getBoundingClientRect().height, 0, "space alone takes no room");
    el.remove();
  });

  it("draws its text as text, never as markup, keeping line breaks and wrapping long words", async () => {
    const text = "first line\nsecond <b>line</b> <img src=x onerror=alert(1)> supercalifragilisticexpialidocious";
    const el = await mount({ text });
    const body = el.querySelector("[part~=lc-message-text]");
    assert.equal(body.textContent, text);
    assert.equal(el.querySelector("b"), null);
    assert.equal(el.querySelector("img"), null);
    assert.equal(getComputedStyle(body).whiteSpace, "pre-wrap");
    assert.equal(getComputedStyle(body).overflowWrap, "anywhere");
  });

  it("styles mine and theirs separately, and can be made square and flat from the root", async () => {
    const theirs = await mount({ text: "Hi" });
    const mine = await mount({ text: "Hey", mine: "" });
    const theirBubble = theirs.querySelector("[part~=lc-message-bubble]");
    const myBubble = mine.querySelector("[part~=lc-message-bubble]");
    assert.notEqual(getComputedStyle(myBubble).backgroundColor, getComputedStyle(theirBubble).backgroundColor);
    assert.notEqual(getComputedStyle(myBubble).color, getComputedStyle(theirBubble).color);
    assert.equal(getComputedStyle(theirBubble).alignSelf === "self-end", false);
    const root = document.documentElement;
    root.style.setProperty("--lc-message-border-radius", "0px");
    root.style.setProperty("--lc-message-shadow", "none");
    root.style.setProperty("--lc-message-background", "rgb(1, 2, 3)");
    root.style.setProperty("--lc-message-mine-background", "rgb(4, 5, 6)");
    try {
      const square = await mount({ text: "Square", position: "first" });
      const squareMine = await mount({ text: "Mine", mine: "", position: "middle" });
      for (const bubble of [square.querySelector("[part~=lc-message-bubble]"), squareMine.querySelector("[part~=lc-message-bubble]")]) {
        assert.equal(getComputedStyle(bubble).borderStartStartRadius, "0px");
        assert.equal(getComputedStyle(bubble).borderEndEndRadius, "0px");
        assert.equal(getComputedStyle(bubble).boxShadow, "none");
      }
      assert.equal(getComputedStyle(square.querySelector("[part~=lc-message-bubble]")).backgroundColor, "rgb(1, 2, 3)");
      assert.equal(getComputedStyle(squareMine.querySelector("[part~=lc-message-bubble]")).backgroundColor, "rgb(4, 5, 6)");
    } finally {
      for (const name of ["--lc-message-border-radius", "--lc-message-shadow", "--lc-message-background", "--lc-message-mine-background"]) root.style.removeProperty(name);
    }
  });

  it("shows the author only on the first message of a run, tinted by authorColor", async () => {
    const single = await mount({ author: "Ana", authorColor: "rgb(7, 8, 9)", text: "Hi" });
    assert.equal(single.querySelector("[part~=lc-message-author]")?.textContent, "Ana");
    assert.equal(getComputedStyle(single.querySelector("[part~=lc-message-author]")).color, "rgb(7, 8, 9)");
    const first = await mount({ author: "Ana", position: "first", text: "Hi" });
    assert.ok(first.querySelector("[part~=lc-message-author]"));
    for (const position of ["middle", "last"]) {
      const el = await mount({ author: "Ana", position, text: "Hi" });
      assert.equal(el.querySelector("[part~=lc-message-author]"), null);
    }
  });

  it("draws state only on mine, with a check for sent, two for delivered and an accented read", async () => {
    const theirs = await mount({ state: "sent", text: "Hi" });
    assert.equal(theirs.querySelector("[part~=lc-message-state]"), null);

    const sent = await mount({ mine: "", state: "sent", text: "Hi" });
    const sentState = sent.querySelector("[part~=lc-message-state]");
    assert.equal(sentState.getAttribute("aria-label"), "Sent");
    assert.equal(sentState.querySelector("lc-icon").getAttribute("name"), "check");

    const delivered = await mount({ mine: "", state: "delivered", text: "Hi" });
    const deliveredState = delivered.querySelector("[part~=lc-message-state]");
    assert.equal(deliveredState.getAttribute("aria-label"), "Delivered");
    assert.equal(deliveredState.querySelector("lc-icon").getAttribute("name"), "check-check");

    document.documentElement.style.setProperty("--lc-message-read-color", "rgb(9, 8, 7)");
    try {
      const read = await mount({ mine: "", state: "read", text: "Hi" });
      const readState = read.querySelector("[part~=lc-message-state]");
      assert.equal(readState.getAttribute("aria-label"), "Read");
      assert.equal(readState.querySelector("lc-icon").getAttribute("name"), "check-check");
      assert.equal(getComputedStyle(readState).color, "rgb(9, 8, 7)");
    } finally {
      document.documentElement.style.removeProperty("--lc-message-read-color");
    }
  });

  it("offers Retry on a failed message and emits message-retry", async () => {
    const el = await mount({ mine: "", state: "failed", text: "Hi" });
    let retries = 0;
    el.addEventListener("message-retry", () => retries++);
    const button = el.querySelector("[part~=lc-message-retry]");
    assert.ok(button);
    assert.equal(button.textContent.trim(), "Retry");
    button.click();
    assert.equal(retries, 1);
    const theirs = await mount({ state: "failed", text: "Hi" });
    assert.equal(theirs.querySelector("[part~=lc-message-retry]"), null);
  });

  it("projects quote, media, reactions and rich content into their slots", async () => {
    const el = await mount();
    for (const [slot, tag] of [["quote", "blockquote"], ["media", "img"], ["reactions", "span"]]) {
      const child = document.createElement(tag);
      child.setAttribute("slot", slot);
      child.textContent = slot;
      el.append(child);
    }
    const rich = document.createElement("strong");
    rich.textContent = "Rich";
    el.append(rich);
    await tick();
    const text = el.querySelector("[part~=lc-message-content]");
    assert.equal(text.querySelector("strong")?.textContent, "Rich");
    assert.equal(el.querySelector("[part~=lc-message-quote] blockquote")?.textContent, "quote");
    assert.equal(el.querySelector("[part~=lc-message-media] img")?.textContent, "media");
    assert.equal(el.querySelector("[part~=lc-message-reactions] span")?.textContent, "reactions");
  });
});
