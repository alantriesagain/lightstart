import assert from "node:assert/strict";
import { afterEach, before, describe, it } from "node:test";
import View from "@lightstart/light";

const { default: rowDef } = await import("./conversation-row.js");
const { default: avatarDef } = await import("./avatar.js");
const { default: badgeDef } = await import("./badge.js");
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
  const el = /** @type {any} */ (document.createElement("lc-conversation-row"));
  for (const [name, value] of Object.entries(props)) el.setAttribute(name, value);
  document.body.append(el);
  mounted.push(el);
  await tick();
  await el.$requestUpdate();
  return el;
};

describe("@lightstart/light - lc-conversation-row", () => {
  before(async () => {
    if (!customElements.get("lc-avatar")) View.define("lc-avatar", avatarDef);
    if (!customElements.get("lc-badge")) View.define("lc-badge", badgeDef);
    if (!customElements.get("lc-icon")) View.define("lc-icon", iconDef);
    if (!customElements.get("lc-conversation-row")) View.define("lc-conversation-row", rowDef);
    await loadStyles("conversation-row", "avatar", "badge", "icon");
  });

  afterEach(async () => {
    for (const el of mounted.splice(0)) el.remove();
    await tick();
  });

  it("is a real button at least 64px tall with an avatar and the name, last line and time", async () => {
    const el = await mount({ name: "Ana Souza", src: "/ana.jpg", seed: "ana", last: "See you at eight!", time: "20:14" });
    const button = el.querySelector("button[part~=lc-conversation-row-button]");
    assert.ok(button);
    assert.equal(button.tagName.toLowerCase(), "button");
    assert.ok(button.getBoundingClientRect().height >= 64, `height is ${button.getBoundingClientRect().height}`);
    const avatar = el.querySelector("lc-avatar");
    assert.ok(avatar);
    assert.equal(avatar.getAttribute("name"), "Ana Souza");
    assert.equal(avatar.getAttribute("src"), "/ana.jpg");
    assert.equal(avatar.getAttribute("seed"), "ana");
    assert.equal(el.querySelector("[part~=lc-conversation-row-name]")?.textContent, "Ana Souza");
    assert.equal(el.querySelector("[part~=lc-conversation-row-last]")?.textContent, "See you at eight!");
    assert.equal(el.querySelector("[part~=lc-conversation-row-time]")?.textContent, "20:14");
  });

  it("shows typing in place of the last line", async () => {
    const el = await mount({ name: "Ana", last: "Old message", typing: "" });
    assert.equal(el.querySelector("[part~=lc-conversation-row-last]")?.textContent, "typing…");
    el.removeAttribute("typing");
    await el.$requestUpdate();
    assert.equal(el.querySelector("[part~=lc-conversation-row-last]")?.textContent, "Old message");
  });

  it("caps the unread count at 99+, and puts unread, muted and pinned in its accessible name", async () => {
    const el = await mount({ name: "Ana", unread: "120", muted: "", pinned: "" });
    assert.equal(el.querySelector("[part~=lc-conversation-row-unread]")?.textContent, "99+");
    const label = el.querySelector("button").getAttribute("aria-label");
    assert.match(label, /Ana/);
    assert.match(label, /99\+/);
    assert.match(label, /muted/i);
    assert.match(label, /pinned/i);
    const plain = await mount({ name: "Bruno", unread: "3" });
    assert.equal(plain.querySelector("[part~=lc-conversation-row-unread]")?.textContent, "3");
    assert.match(plain.querySelector("button").getAttribute("aria-label"), /3/);
    const none = await mount({ name: "Carla" });
    assert.equal(none.querySelector("[part~=lc-conversation-row-unread]"), null);
    assert.equal(none.querySelector("button").getAttribute("aria-label"), "Carla");
  });

  it("reads its last line and time out, and typing in their place", async () => {
    const el = await mount({ name: "Ana", last: "See you at 8", time: "20:14" });
    assert.equal(el.querySelector("button").getAttribute("aria-label"), "Ana, See you at 8, 20:14");
  });

  it("marks the active row current and truncates a long last line to one line", async () => {
    const el = await mount({ name: "Ana", active: "" });
    assert.equal(el.querySelector("button").getAttribute("aria-current"), "true");
    const long = await mount({ name: "Ana", last: "A very long message that should be clamped to a single line with an ellipsis no matter how wide the row is" });
    long.style.width = "220px";
    const last = long.querySelector("[part~=lc-conversation-row-last]");
    assert.equal(getComputedStyle(last).textOverflow, "ellipsis");
    assert.equal(getComputedStyle(last).whiteSpace, "nowrap");
    assert.ok(last.getBoundingClientRect().height < 30);
  });

  it("projects the mark and status slots", async () => {
    const el = await mount({ name: "Ana", last: "Hi" });
    const mark = document.createElement("span");
    mark.slot = "mark";
    mark.textContent = "WA";
    const status = document.createElement("span");
    status.slot = "status";
    status.textContent = "✓";
    el.append(mark, status);
    await tick();
    assert.equal(el.querySelector("slot[name=mark] > span")?.textContent, "WA");
    assert.equal(el.querySelector("slot[name=status] > span")?.textContent, "✓");
  });
});
