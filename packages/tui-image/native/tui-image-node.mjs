/**
 * @file The image decoder call (image.c) under node: the stand-in runs the
 * host executable built from the same C function, with inherited streams, so
 * stdout bytes, stderr messages and exit codes are the native ones.
 */
import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const host = join(dirname(fileURLToPath(import.meta.url)), "out", "image-host");

globalThis.image_decode_stdout = (path, maxWidth, maxHeight) => {
  const run = spawnSync(host, [String(path), String(maxWidth), String(maxHeight)], { stdio: ["ignore", "inherit", "inherit"] });
  if (run.error) {
    process.stderr.write(String(run.error.message) + "\n");
    return 1;
  }
  return run.status === null ? 1 : run.status;
};
