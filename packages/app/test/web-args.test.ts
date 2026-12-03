/**
 * @file The web host's URL arguments: the query becomes argv for the app's own arguments, and an
 * undeclared parameter or a value outside a declared choice is left out rather than thrown, since
 * an address anyone can type, or an old link, must never stop the app.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { queryArgv } from "../web/args.ts";
import type { App } from "../index.ts";

const app = {
  argsSchema: {
    theme: { choices: ["cobalt", "night"], description: "A theme" },
    open: { description: "An app to open" },
    fast: { flag: true, description: "Start at once" },
  },
} as unknown as App;

describe("the web host's URL arguments", () => {
  it("passes the app's own arguments as argv, a flag bare", () => {
    assert.deepEqual(queryArgv(app, "?theme=night&open=files&fast"), ["--theme", "night", "--open", "files", "--fast"]);
  });

  it("leaves out what the app does not declare, and a value outside its choices, rather than stopping the app", () => {
    const warn = console.warn;
    const warned: string[] = [];
    console.warn = (text: string) => warned.push(text);
    try {
      assert.deepEqual(queryArgv(app, "?theme=dark&look=palette&open=files"), ["--open", "files"]);
    } finally {
      console.warn = warn;
    }
    assert.equal(warned.length, 1);
    assert.match(warned[0] ?? "", /theme=dark/);
  });
});
