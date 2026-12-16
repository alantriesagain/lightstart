// --hub: the hub as a process instead of the interface (ASSISTANT.md, The hub). --hub-stop asks the
// running one to stop. It shares nothing with the app: no terminal, no folder, its own log under the
// store.
import { hubMain } from "../hub/cli.ts";
import { Store } from "../services/store.ts";

/** `--hub` starts it; `--hub-stop` (or `stop`) stops the one running. */
export const matches = (argv: readonly string[]): boolean => argv.includes("--hub") || argv.includes("--hub-stop");

export const main = (argv: readonly string[], build: string): Promise<number> => hubMain(Store.defaultRoot(), argv.slice(), build);
