// --relay [--port N] [--bind 127.0.0.1]: the worker's relay (REMOTE.md, "Keys on another machine"), an
// HTTP server on the loopback that forwards model requests to the providers with the keys held here.
// It shares nothing with the app: no terminal, no folder, its own log.
import { log, nameLog, openLogIn } from "@lightstart/lib/log.ts";
import { Auth } from "../light-agent/auth.ts";
import { LightAgentConfig } from "../light-agent/config.ts";
import { ModelRegistry } from "../light-agent/model/registry.ts";
import { LightAgentPaths } from "../light-agent/paths.ts";
import { identity } from "../identity.ts";
import { Relay, RelayOptions } from "../services/relay.ts";
import { Store } from "../services/store.ts";

export const matches = (argv: readonly string[]): boolean => argv.includes("--relay");

/** The port and bind the words ask for; a bad value throws with what to fix. */
export class RelayArgs {
  static parse(argv: readonly string[]): RelayOptions {
    const a = new RelayOptions();
    for (let i = 0; i < argv.length; i++) {
      const word = argv[i];
      if (word === "--relay") continue;
      if (word === "--port") {
        const value = argv[i + 1];
        if (value === undefined) throw new Error("--port needs a number");
        const port = Number(value);
        if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error("--port needs a port number, not " + value);
        a.port = port;
        i++;
        continue;
      }
      if (word === "--bind") {
        const value = argv[i + 1];
        if (value === undefined) throw new Error("--bind needs an address");
        a.bind = value;
        i++;
        continue;
      }
      if (word.startsWith("--")) throw new Error("unknown option: " + word);
    }
    return a;
  }
}

export const main = async (argv: readonly string[], build: string): Promise<number> => {
  let args: RelayOptions;
  try {
    args = RelayArgs.parse(argv.slice());
  } catch (err) {
    console.error(identity.name + " relay: " + (err instanceof Error ? err.message : String(err)));
    return 2;
  }
  const paths = new LightAgentPaths(Store.defaultRoot());
  const config = LightAgentConfig.read(paths.configPath());
  const registry = ModelRegistry.builtIn();
  config.addProviders(registry);
  const auth = new Auth(paths.authPath());
  const relay = new Relay(registry, auth);
  nameLog(identity.name + "-relay");
  openLogIn(paths.logsDir(), 10);
  log(build + " relay");
  const why = await relay.start(args);
  if (why.length > 0) {
    log("not started: " + why);
    console.error(identity.name + " relay: " + why);
    return 1;
  }
  const withKey: string[] = [];
  for (const p of registry.providers) if (p.auth !== "none" && auth.keyFor(p).length > 0) withKey.push(p.id);
  console.log("relay on " + args.bind + ":" + String(relay.port) + " for " + (withKey.length > 0 ? withKey.join(", ") : "no provider with a key"));
  log("relay on " + args.bind + ":" + String(relay.port) + " for " + withKey.join(", "));
  return new Promise<number>((settle) => {
    let stopped = false;
    const end = (why: string): void => {
      if (stopped) return;
      stopped = true;
      log(why);
      relay.stop();
      settle(0);
    };
    process.on("SIGTERM", () => end("signal SIGTERM"));
    process.on("SIGINT", () => end("signal SIGINT"));
  });
};
