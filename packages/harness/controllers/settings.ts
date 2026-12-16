// What the user keeps, for the real app: the store (the identity's store folder, or its environment
// variable; none with the app's ephemeral flag, so tests and live checks leave nothing behind), an
// old store the app moves over, and config.json as read. The plugins' own sections are written into
// a new config.json once the app knows its plugins (`seed`). A test's run has none of it. Each start
// reads them anew.
import { Controller } from "@lightstart/light/controller/class.ts";
import { Config, PluginDefault, Store } from "../services/store.ts";
import { current } from "../current.ts";
import { identity } from "../identity.ts";

/** One start's settings. */
export class Settings {
  store: Store | null = null;
  config: Config | null = null;
  /** Why an earlier store was not moved, or what was moved ("" for neither). */
  migrated = "";
}

export class SettingsController extends Controller {
  /** This start's. */
  current = new Settings();

  constructor() {
    super("settings");
  }

  override connected(): Promise<void> | null {
    const s = new Settings();
    this.current = s;
    if (!current.run.real) return null;
    const ownHome = (process.env[identity.storeEnv] ?? "").length === 0;
    const renamed = ownHome && !this.ephemeral() ? this.renameOldStore() : "";
    const store = this.ephemeral() ? null : new Store(Store.defaultRoot());
    s.store = store;
    s.migrated = renamed.length > 0 ? renamed : store !== null && ownHome ? this.importOld(store) : "";
    s.config = store !== null ? store.readConfig() : null;
    this.afterRead(store, s.config);
    return null;
  }

  /** Whether this start keeps no store (the app's --ephemeral). */
  ephemeral(): boolean {
    return false;
  }

  /** Move the app's older store to the store folder before it opens; answers what moved ("" for nothing). */
  renameOldStore(): string {
    return "";
  }

  /** Move an earlier store's data into the store; answers what moved ("" for nothing). */
  importOld(_store: Store): string {
    return "";
  }

  /** Once the store and config are read (the app tells its log). */
  afterRead(_store: Store | null, _config: Config | null): void {}

  /** A first run's config.json, written with each plugin's section (`defaults`) once the plugins are known. */
  seed(defaults: PluginDefault[]): void {
    const s = this.current;
    if (s.store !== null && s.config !== null) s.store.seedConfig(s.config, defaults);
  }
}
