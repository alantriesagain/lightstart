/**
 * @file lc-footer's links and socials: a plain link is a bare anchor, `rel` is written as given (so
 * `rel: "external"` leaves a same-origin link to the browser rather than the app's router), and
 * `external` opens a new tab with `noopener`.
 */
import assert from "node:assert/strict";
import { afterEach, before, describe, it } from "node:test";
import View from "@lightstart/light";

const { default: footerDef } = await import("./footer.js");

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

/** @type {Element[]} */
const mounted = [];

const footer = async (/** @type {Record<string, unknown>} */ props) => {
  const el = /** @type {any} */ (document.createElement("lc-footer"));
  Object.assign(el, props);
  document.body.append(el);
  mounted.push(el);
  await el.$requestUpdate();
  return el;
};

const anchor = (/** @type {Element} */ el, /** @type {string} */ label) =>
  /** @type {HTMLAnchorElement} */ ([...el.querySelectorAll("a.footer-link")].find((a) => a.textContent?.trim() === label));

describe("@lightstart/components - lc-footer links", () => {
  before(() => {
    View.define("lc-footer", footerDef);
  });

  afterEach(async () => {
    for (const el of mounted.splice(0)) el.remove();
    await tick();
  });

  it("writes rel and target only when a link asks", async () => {
    const el = await footer({
      columns: [{
        title: "Links",
        links: [
          { label: "Plain", href: "/plain" },
          { label: "Redirect", href: "/discord", rel: "external" },
          { label: "Away", href: "https://example.com/", external: true },
          { label: "Both", href: "https://example.com/", external: true, rel: "me" },
        ],
      }],
    });
    const plain = anchor(el, "Plain");
    assert.equal(plain.getAttribute("href"), "/plain");
    assert.equal(plain.hasAttribute("rel"), false);
    assert.equal(plain.hasAttribute("target"), false);
    assert.equal(anchor(el, "Redirect").getAttribute("rel"), "external");
    assert.equal(anchor(el, "Redirect").hasAttribute("target"), false);
    assert.equal(anchor(el, "Away").getAttribute("target"), "_blank");
    assert.equal(anchor(el, "Away").getAttribute("rel"), "noopener");
    assert.equal(anchor(el, "Both").getAttribute("rel"), "me");
  });

  it("gives a social link the same rel and target", async () => {
    const el = await footer({ socials: [{ icon: "github", href: "https://example.com/", external: true }, { icon: "chat", href: "/chat", rel: "external" }] });
    const [away, chat] = /** @type {HTMLAnchorElement[]} */ ([...el.querySelectorAll("a.footer-social")]);
    assert.equal(away?.getAttribute("target"), "_blank");
    assert.equal(away?.getAttribute("rel"), "noopener");
    assert.equal(chat?.getAttribute("rel"), "external");
    assert.equal(chat?.hasAttribute("target"), false);
  });
});
