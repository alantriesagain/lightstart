import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Result } from "../prove.ts";
import { proveFile } from "../prove.ts";

/** The path of an example. */
export const example = (name: string): string => fileURLToPath(new URL(`./examples/${name}`, import.meta.url));

/** What `light prove --test` says of files with these texts; the first is the source. */
export const proveTexts = async (files: Record<string, string>): Promise<Result[]> => {
  const folder = mkdtempSync(join(tmpdir(), "light-prove-"));
  try {
    for (const [name, text] of Object.entries(files)) writeFileSync(join(folder, name), text);
    return await proveFile(join(folder, Object.keys(files)[0] ?? ""), null);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
};
