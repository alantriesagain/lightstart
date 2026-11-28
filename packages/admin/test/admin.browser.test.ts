// node-only
/**
 * @file Runs the admin's browser test through `light test` in a temp fixture
 * project: the admin app is generated with `generate(..., { app })` from this
 * package's `app/`, the fixture tool package declares `light.admin`, and the
 * copied test opens the generated manifest in Chromium.
 */

import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { done, eqn, ok } from "@lightstart/test/assert.ts";
import { generateAdmin } from "../node/app.ts";
import { createAdminProject } from "./fixture.ts";

const cli = fileURLToPath(new URL("../../cli/bin/light.js", import.meta.url));
const template = fileURLToPath(new URL("browser/admin.browser.test.ts.tpl", import.meta.url));

const main = async (): Promise<void> => {
  const project = createAdminProject();
  try {
    const admin = await generateAdmin(project);
    ok("the admin app generated for the browser test", admin !== null);
    if (admin === null) return done();
    mkdirSync(join(project, "test"), { recursive: true });
    copyFileSync(template, join(project, "test", "admin.browser.test.ts"));
    const run = spawnSync(process.execPath, ["--no-warnings", cli, "test", "test/admin.browser.test.ts"], {
      cwd: project,
      env: { ...process.env, LIGHT_PROJECT_DIR: project, NO_COLOR: "1" },
      encoding: "utf8",
    });
    eqn("the admin browser test passes", run.status ?? 1, 0);
    if ((run.status ?? 1) !== 0) console.log(run.stdout, run.stderr);
  } finally {
    rmSync(project, { recursive: true, force: true });
  }
  done();
};

await main();
