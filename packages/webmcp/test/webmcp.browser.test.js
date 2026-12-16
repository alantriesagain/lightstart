import assert from "node:assert/strict";
import { after, describe, it } from "node:test";
import T from "@lightstart/light/types";
import { registerTools } from "../index.ts";

/** @typedef {{ getTools: () => Promise<Array<Record<string, unknown>>> }} ModelContext */

const globals = /** @type {Record<string, unknown>} */ (/** @type {unknown} */ (globalThis));
const documentObject = /** @type {Record<string, unknown> | undefined} */ (globals.document);
const context = /** @type {ModelContext | undefined} */ (documentObject?.modelContext);

/**
 * @param {() => boolean} predicate
 * @param {string} label
 * @param {number} [timeout]
 */
const waitFor = async (predicate, label, timeout = 5000) => {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    if (predicate()) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error(`timed out waiting for ${label}`);
};

describe(
  "webmcp in Chromium",
  {
    skip:
      context === undefined
        ? "document.modelContext needs Chromium launched with --enable-features=WebMCP"
        : false,
  },
  () => {
    /** @type {() => void} */
    let unregister = () => {};
    after(() => unregister());

    it("registers a T tool and lists it in getTools", async () => {
      unregister = registerTools([
        {
          name: "browser_probe",
          description: "Echo the text back",
          input: { text: T.string({ required: true }) },
          execute: (input) => ({ echo: /** @type {{ text: string }} */ (input).text }),
        },
      ]);
      await waitFor(
        () => context !== undefined && context.getTools !== undefined,
        "a model context",
      );
      /** @type {Array<Record<string, unknown>>} */
      let tools = [];
      if (context !== undefined) tools = await context.getTools();
      const tool = tools.find((entry) => entry.name === "browser_probe");
      assert.ok(tool, "the registered tool is listed");
      assert.equal(tool.description, "Echo the text back");
      assert.equal(/** @type {Record<string, unknown>} */ (tool.inputSchema).type, "object");
    });
  },
);
