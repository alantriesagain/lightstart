/**
 * @file The `jsonl` adapter type: a store's models as JSON Lines files, one per
 * model, in the store's folder: its `at`, else the folder the type was made
 * with, else the app's `--data` argument, else `.data`. The terminal host runs
 * it, and so can any node or scriptc process that keeps its own stores (a
 * backend serving a page with `@lightstart/app/serve`).
 */

import { createAdapter, hasAdapter, registerStorageAdapter } from "@lightstart/light/model/adapter";
import JsonlAdapter from "@lightstart/light/model/jsonl";
import type { ModelSchema, StorageAdapter } from "@lightstart/light/model/types.ts";
import type { App } from "./index.ts";
import { AdapterType } from "./stores.ts";
import { fileIO } from "./file-io.ts";

const openJsonl = async (store: string, dir: string): Promise<StorageAdapter> => {
  if (!hasAdapter("jsonl")) registerStorageAdapter("jsonl", JsonlAdapter);
  const db = createAdapter("jsonl", { name: store, dir, io: fileIO(dir) });
  await db.init();
  return db;
};

/** JSON Lines files: a file per model in the store's folder (`at`, else the type's `dir`, else `--data`). */
export class JsonlAdapterType extends AdapterType {
  readonly name = "jsonl";
  private readonly dir: string;

  /** `dir`: the folder a store without its own `at` keeps its files in ("" to read `--data`). */
  constructor(dir = "") {
    super();
    this.dir = dir;
  }

  open(app: App, store: string, at: string, _models: Record<string, ModelSchema>, _main: boolean): Promise<StorageAdapter> {
    const folder = at.length > 0 ? at : this.dir.length > 0 ? this.dir : app.args.string("data") ?? ".data";
    return openJsonl(store, folder);
  }
}
