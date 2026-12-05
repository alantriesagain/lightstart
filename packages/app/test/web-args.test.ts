/**
 * @file The web host's URL arguments: the query becomes argv for the app's own arguments, and an
 * undeclared parameter or a value outside a declared choice is left out rather than thrown, since
 * an address anyone can type, or an old link, must never stop the app.
 */

import { done, eq, eqn, ok } from "@lightstart/test/assert.ts";
import { argWarnings, queryArgv } from "../web/args.ts";
import { App } from "../index.ts";

const app = new App({
  name: "test",
  host: "web",
  args: {
    theme: { choices: ["cobalt", "night"], description: "A theme" },
    open: { description: "An app to open" },
    fast: { flag: true, description: "Start at once" },
  },
});

eq(
  "passes the app's own arguments as argv, a flag bare",
  JSON.stringify(queryArgv(app, "?theme=night&open=files&fast")),
  JSON.stringify(["--theme", "night", "--open", "files", "--fast"]),
);

const warn = argWarnings.write;
const warned: string[] = [];
argWarnings.write = (text: string) => warned.push(text);
try {
  eq(
    "leaves out what the app does not declare, and a value outside its choices, rather than stopping the app",
    JSON.stringify(queryArgv(app, "?theme=dark&look=palette&open=files")),
    JSON.stringify(["--open", "files"]),
  );
} finally {
  argWarnings.write = warn;
}
eqn("warns once", warned.length, 1);
ok("names the parameter", /theme=dark/.test(warned[0] ?? ""));
done();
