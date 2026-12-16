/** The app's identity: the name it writes into behaviour and where it keeps its folders. An app sets its own values at its start; the defaults are lightcode's. */
export class AppIdentity {
  /** The app's name: the log's, crash reports', the hub's `by` on tasks, window titles' fallback. */
  name = "lightcode";
  /** The store's folder under the home folder. */
  storeFolder = ".lightcode";
  /** The environment variable that moves the store. */
  storeEnv = "LIGHTCODE_HOME";
  /** A project's folder of plugins, prompt.md and config.json. */
  projectFolder = ".lightcode";
  /** The MCP server's name, so the agents' tools are `mcp__<mcpServer>__<Tool>`. */
  mcpServer = "lightcode";
  /** The global plugins call, `lightcode.plugin(...)`. */
  pluginGlobal = "lightcode";
}

/** The identity lightcode uses, its own values by default. */
export const identity = new AppIdentity();
