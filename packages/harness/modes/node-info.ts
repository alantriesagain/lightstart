// --node-info: what this machine offers as a worker (REMOTE.md, "Nodes"), as one JSON object on
// stdout. A client reads it over SSH to learn the agents here, their logins, the light agent's keys,
// whether a box is available and what the hub serves. Nothing of the interface starts.
import { defaultNodeInfoOptions, gatherNodeInfo } from "../services/worker/node-info.ts";

export const matches = (argv: readonly string[]): boolean => argv.includes("--node-info");

export const main = async (_argv: readonly string[]): Promise<number> => {
  const info = await gatherNodeInfo(defaultNodeInfoOptions());
  console.log(JSON.stringify(info.toJson()));
  return 0;
};
