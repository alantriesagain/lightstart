// `lightcode --hub` is the hub as a process (ASSISTANT.md, The hub), started detached by
// src/hub/client.ts. Its log is a file of its own under the store's logs; SIGTERM and SIGINT stop it,
// SIGHUP is ignored so it outlives the terminal, and a state file that went away (a stop, or a hub
// that replaced this one) ends it. `lightcode --hub-stop` asks a running hub to stop instead.
import { join } from "node:path";
import { log, nameLog, openLogIn } from "@lightstart/lib/log.ts";
import { identity } from "../identity.ts";
import { Hub, HubOptions, startHub } from "./daemon.ts";
import { HubClient } from "./client.ts";

/** Run the hub over the store at `storeRoot`, or stop the one running there; settles with the exit code. */
export const hubMain = (storeRoot: string, args: string[], build: string): Promise<number> => {
  nameLog(identity.name + "-hub");
  openLogIn(join(storeRoot, "logs"), 5);
  log(build + " hub");
  if (args.includes("--hub-stop") || args.includes("stop")) {
    return new HubClient(storeRoot).stop().then((stopped: boolean) => {
      if (!stopped) {
        log("no hub to stop");
        console.error(identity.name + " hub: no hub is running");
        return 1;
      }
      log("stopped");
      return 0;
    });
  }
  return new Promise((resolve) => {
    const o = new HubOptions();
    void startHub(storeRoot, o).then((r: Hub | string) => {
      if (typeof r === "string") {
        log("not started: " + r);
        console.error(identity.name + " hub: " + r);
        resolve(1);
        return;
      }
      const hub = r;
      let stopped = false;
      const end = (why: string, code: number): void => {
        if (stopped) return;
        stopped = true;
        log(why);
        clearInterval(watch);
        hub.stop();
        resolve(code);
      };
      hub.onStop = () => end("stopped", 0);
      const watch = setInterval(() => {
        if (!hub.ownsState()) end("the state file went away: stopping", 0);
      }, 5000);
      process.on("SIGTERM", () => end("signal SIGTERM", 0));
      process.on("SIGINT", () => end("signal SIGINT", 0));
      process.on("SIGHUP", () => log("signal SIGHUP ignored: the hub outlives its terminal"));
    });
  });
};
