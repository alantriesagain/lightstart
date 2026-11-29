/**
 * @file The backend over the node driver: `createNodeBackend(options)` is
 * `createBackend` with `@lightstart/sqlite/node` as the driver. A native app
 * imports the native driver and passes it to `createBackend` directly.
 */

import { Database } from "@lightstart/sqlite/node";

import { createBackend } from "./index.ts";

import type { Backend, CreateOptions } from "../index.ts";

/** Open a backend over `dbPath` (or `db`) with node's own SQLite. */
export const createNodeBackend = (options: CreateOptions = {}): Promise<Backend> => createBackend({ ...options, driver: Database });

export default createNodeBackend;
