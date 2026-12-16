// --light-agent: the app's own agent, speaking ACP on stdio instead of the interface. It shares
// nothing with the app below but the binary and its log: no terminal, no folder. Its built-in
// plugins are the ones beside the binary (a development build's dist/plugins), else the ones
// `light install` wrote into the user's plugin folder, which it reads anyway.
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { sourcesIn } from "@lightstart/plugins/sources.ts";
import { lightAgentMain, isLightAgentArgs } from "../light-agent/cli.ts";
import { Store } from "../services/store.ts";

// --serve-agent light-agent passes the light agent's own options through (--light-agent-fake, a model): that run is
// serve-agent's, which turns the light agent's remote tools on.
export const matches = (argv: readonly string[]): boolean => isLightAgentArgs(argv.slice()) && !argv.includes("--serve-agent");

export const main = (argv: readonly string[], build: string): Promise<number> => {
  const beside = join(dirname(process.execPath), "plugins");
  return lightAgentMain(Store.defaultRoot(), argv.slice(), build, existsSync(beside) ? sourcesIn(beside) : []);
};
