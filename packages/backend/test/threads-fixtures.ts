/**
 * @file The model and backend the thread tests share, so the primary and its
 * workers open the same file.
 */

import T from "@lightstart/light/types";

import { createNodeBackend } from "../server/node.ts";

import type { Backend, Mailer } from "../index.ts";

export const models = () => ({
  note: {
    title: T.string({ required: true }),
    $permissions: { read: "public", create: "public", write: "public", delete: "public" },
  },
});

export const openBackend = (dbPath: string, mailer: Mailer = { send: () => undefined }): Promise<Backend> =>
  createNodeBackend({ dbPath, models: models(), mailer });
