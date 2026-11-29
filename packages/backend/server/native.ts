/**
 * @file The backend over the native driver: a scriptc binary passes the
 * native database class the same way the node entry passes node's. The core
 * imports no driver, so only this file reaches `@lightstart/sqlite/native`.
 */

import { Database } from "@lightstart/sqlite/native";

import { createBackend } from "./index.ts";

import type { Backend, CreateOptions } from "../index.ts";

/** Open a backend over `db` (native driver) or `dbPath` with the native driver. */
export const createNativeBackend = (options: CreateOptions = {}): Promise<Backend> => createBackend({ ...options, driver: Database });

export default createNativeBackend;
