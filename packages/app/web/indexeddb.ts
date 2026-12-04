/// <reference lib="dom" />
/**
 * @file The web host's IndexedDB adapter type, kept apart from the host's DOM pieces so
 * the worker's entry can open it without loading a view base class.
 */

import { createAdapter, hasAdapter, registerStorageAdapter } from "@lightstart/light/model/adapter";
import type { ModelSchema, StorageAdapter } from "@lightstart/light/model/types.ts";
import type { App } from "../index.ts";
import { AdapterType } from "../stores.ts";

const openIndexedDB = (name: string, store: string, models: Record<string, ModelSchema>, main: boolean): Promise<StorageAdapter> =>
  import("@lightstart/light/model/indexeddb").then(async (module) => {
    if (!hasAdapter("indexeddb")) registerStorageAdapter("indexeddb", module.default);
    const db = createAdapter("indexeddb", { name, appStore: store, version: 1, models, isDefaultAdapter: main });
    await db.init();
    return db;
  });

/** The page's IndexedDB: a database per store, the app's name for `main` unless the store names one (`at`), holding the models whose `$store` names that store. */
export class IndexedDBAdapterType extends AdapterType {
  readonly name = "indexeddb";

  open(app: App, store: string, at: string, models: Record<string, ModelSchema>, main: boolean): Promise<StorageAdapter> {
    return openIndexedDB(at.length > 0 ? at : main ? app.name : app.name + ":" + store, store, models, main);
  }
}
