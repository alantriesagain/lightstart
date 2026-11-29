/**
 * @file The worker `serveThreads` spawns: the shared backend plus a `/thread`
 * route naming it.
 */

import { App, fail, json } from "@lightstart/server";
import { serveWorker } from "@lightstart/server/node";
import { threadId, workerData } from "node:worker_threads";

import { openBackend } from "./threads-fixtures.ts";

const path = process.env["LIGHT_BACKEND_SQLITE_PATH"] ?? ":memory:";
const backend = await openBackend(path);
const app = new App();
app.get("/thread", () => json({ thread: threadId }));
app.all("/*", async (c) => (await backend.app.handle(c)) ?? fail("not found", 404));
await serveWorker(app, { port: (workerData as { port: number }).port, sockets: {} });
