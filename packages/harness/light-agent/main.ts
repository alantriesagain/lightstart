// The light agent under node, for the app's tests and for development: the same `lightAgentMain` the
// binary runs for `lightcode --light-agent`, over the store `--light-agent-home` names (else $LIGHTCODE_HOME,
// else ~/.lightcode). Run from anywhere: `node <this package>/light-agent/main.ts --light-agent --log <file>`.
import { homedir } from "node:os";
import { join } from "node:path";
import { lightAgentMain } from "./cli.ts";

const args = process.argv.slice(2);
const at = args.indexOf("--light-agent-home");
const env = process.env["LIGHTCODE_HOME"] ?? "";
const home = at >= 0 && at + 1 < args.length ? args[at + 1] : env.length > 0 ? env : join(homedir(), ".lightcode");
void lightAgentMain(home, args, "dev", []).then((code: number) => process.exit(code));
