import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { html, render, svg, unsafeHTML } from "@lightstart/light/html";

if (typeof document === "undefined")
  throw new Error("document is not defined; browser-only suite, run with --browser");

const meta = document.createElement("meta");
meta.httpEquiv = "Content-Security-Policy";
meta.content = "require-trusted-types-for 'script'";
document.head.append(meta);

describe("Trusted Types", () => {
  it("the page refuses a plain string in innerHTML", () => {
    const probe = document.createElement("div");
    assert.throws(() => {
      probe.innerHTML = "<b>no</b>";
    }, TypeError);
  });

  it("renders html, svg and unsafeHTML through light's policy", () => {
    const host = document.createElement("div");
    document.body.append(host);
    render(html`<p class="a">${"text"}</p><svg>${svg`<circle r="2"></circle>`}</svg><div>${unsafeHTML("<i>marked</i>")}</div>`, host);
    assert.equal(host.querySelector("p.a")?.textContent, "text");
    assert.equal(host.querySelector("circle")?.namespaceURI, "http://www.w3.org/2000/svg");
    assert.equal(host.querySelector("div > i")?.textContent, "marked");
    host.remove();
  });
});
