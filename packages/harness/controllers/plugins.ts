// This start's JS plugins (the runtime, the built-in, user and project plugins, their defaults and
// start), a new one each start over the start's host and run. The app makes the bundle (its runtime,
// widgets and API answers) and writes the first run's config defaults.
import { Controller } from "@lightstart/light/controller/class.ts";
import type { PluginDefault } from "../services/store.ts";

/** What a plugins controller holds for one start: its lifecycle and the plugin-facing parts the app reaches. */
export interface PluginBundle {
  /** Set by the shell's owner to take the columns' widths; answers what it could not use. */
  configureSizes: ((columns: unknown) => string) | null;
  defaults(): PluginDefault[];
  close(): void;
  registerCommands(): void;
  trustHere(): void;
  useProjectFolderNow(): string;
  useProjectPlugins(sync: boolean): void;
  trust(): string;
  watchProjectFolder(): void;
  applyProjectConfig(): string;
}

export abstract class PluginsHolder extends Controller {
  /** This start's; set once the start made it. */
  current!: PluginBundle;

  constructor() {
    super("plugins");
  }

  /** Make this start's plugin bundle over the start's host. */
  abstract createBundle(): PluginBundle;

  override connected(): Promise<void> | null {
    this.current = this.createBundle();
    return null;
  }

  /** The plugin sections a first run's config.json gets, once the start's plugins are known. */
  seed(): void {}

  override disconnected(): Promise<void> | null {
    this.current.close();
    return null;
  }
}
