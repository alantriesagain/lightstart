// The agent a start talks to when neither --agent nor config.json's "agent" names one: lightcode's
// own light agent when any model provider the light agent knows has a key (the completer's check), else
// Claude Code when its CLI is found, else the light agent (which then says how to add a key). Under the
// orchestrator profile (config.json's "profile") only an ACP entry with a "device" can be chosen, so
// the default is the first such entry, or none with a line saying to add one.
import { claudeExecutable } from "../agent/executable.ts";
import { agentId } from "../conversation/agent-id.ts";
import { Auth } from "../light-agent/auth.ts";
import { LightAgentConfig } from "../light-agent/config.ts";
import { ModelRegistry } from "../light-agent/model/registry.ts";
import { LightAgentPaths } from "../light-agent/paths.ts";
import { readTextOr } from "@lightstart/lib/fs.ts";
import { parseJson, recordOf, str } from "@lightstart/lib/json.ts";
import { orchestratorAt } from "./store.ts";

const LOCAL_REFUSAL = "the orchestrator profile runs agents on workers only: pick an entry with a device";
const NO_DEVICE = "the orchestrator profile runs agents on workers only: add an ACP entry with a \"device\" to config.json";

/** The agents a plugin registered with a device (the ACP plugin's generated worker entries), by id. */
const registeredDevices = new Set<string>();

/** Keep (or forget, with an empty `device`) that agent `id` runs on a device. */
export const noteDeviceAgent = (id: string, device: string): void => {
  if (device.length > 0) registeredDevices.add(agentId(id));
  else registeredDevices.delete(agentId(id));
};

/** The ACP entries of `configPath` whose `device` is set: the agents the orchestrator profile may use. */
export const deviceAgents = (configPath: string): string[] => {
  const root = recordOf(parseJson(readTextOr(configPath, "")));
  const plugins = root !== null ? recordOf(root["plugins"]) : null;
  const acp = plugins !== null ? recordOf(plugins["acp"]) : null;
  const agents = acp !== null ? recordOf(acp["agents"]) : null;
  const out: string[] = [];
  if (agents === null) return out;
  for (const id of Object.keys(agents)) {
    const entry = recordOf(agents[id]);
    if (entry !== null && str(entry["device"]).length > 0) out.push(agentId(id));
  }
  return out;
};

/**
 * Why agent `id` may not be chosen under `configPath`'s profile ("" when it may): an empty id, the
 * default, has none, and every entry without a `device` runs its process here.
 */
export const agentRefusal = (configPath: string, id: string): string => {
  if (!orchestratorAt(configPath)) return "";
  if (id.length === 0) return NO_DEVICE;
  const want = agentId(id);
  return deviceAgents(configPath).includes(want) || registeredDevices.has(want) ? "" : LOCAL_REFUSAL;
};

/**
 * The agent to talk to: `flag` (--agent) first, else `configAgent`, else the light agent when a provider
 * has a key, else Claude Code when `claudeExecutable` finds its CLI, else the light agent. Under the
 * orchestrator profile the fallback is the first ACP entry with a device ("" for none).
 */
export const chooseAgent = (flag: string, configAgent: string, storeRoot: string, configPath: string, path: string, home: string): string => {
  if (flag.length > 0) return agentId(flag);
  if (configAgent.length > 0) return agentId(configAgent);
  if (orchestratorAt(configPath)) {
    const devices = deviceAgents(configPath);
    return devices.length > 0 ? devices[0] : "";
  }
  const config = LightAgentConfig.read(configPath);
  const registry = ModelRegistry.builtIn();
  config.addProviders(registry);
  const auth = new Auth(new LightAgentPaths(storeRoot).authPath());
  for (const provider of registry.providers) if (auth.usable(provider)) return "light-agent";
  return claudeExecutable("", path, home) !== "claude" ? "claude" : "light-agent";
};
