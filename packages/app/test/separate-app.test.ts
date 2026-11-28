// node-only
/**
 * @file A second app's generation beside the project's own: its sources read
 * from a package, written to `.light/<name>`, its extensions read under
 * `light.admin`, its tags and sync install kept to that app, and the
 * generated manifest opened with `openApp`.
 */

import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import "@lightstart/light/markup";
import { done, eq, ok } from "@lightstart/test/assert.ts";
import type { AppManifest } from "../manifest.ts";
import { generate } from "../node/generate.ts";
import { openApp } from "../test/index.ts";

const app = fileURLToPath(new URL("..", import.meta.url));
const light = fileURLToPath(new URL("../../light", import.meta.url));

const write = (path: string, content: string): void => {
  mkdirSync(join(path, ".."), { recursive: true });
  writeFileSync(path, content);
};

/** A project with its own app, a fake admin package, and dependencies declaring one key each. */
const projectWithAdmin = (): string => {
  const project = mkdtempSync(join(tmpdir(), "light-app-separate-"));
  const modules = join(project, "node_modules");
  mkdirSync(join(modules, "@lightstart"), { recursive: true });
  symlinkSync(realpathSync(app), join(modules, "@lightstart", "app"), "dir");
  symlinkSync(realpathSync(light), join(modules, "@lightstart", "light"), "dir");

  writeFileSync(
    join(project, "package.json"),
    `${JSON.stringify(
      {
        name: "separate-project",
        version: "0.0.0",
        private: true,
        type: "module",
        dependencies: {
          "@lightstart/app": "workspace:*",
          "@lightstart/light": "workspace:*",
          "@example/admin": "workspace:*",
          "@example/site": "workspace:*",
          "@example/devtools": "workspace:*",
        },
      },
      null,
      2,
    )}\n`,
  );

  write(join(project, "src", "app.js"), 'import { defineApp } from "@lightstart/app";\n\nexport default defineApp({ name: "site", host: "web" });\n');

  const admin = join(modules, "@example", "admin");
  write(
    join(admin, "package.json"),
    `${JSON.stringify({ name: "@example/admin", version: "0.0.0", type: "module", light: { admin: "./extension.js", tags: "tags.json" } }, null, 2)}\n`,
  );
  write(join(admin, "extension.js"), 'import { defineExtension } from "@lightstart/app/extensions.ts";\n\nexport default defineExtension({ name: "admin-tool" });\n');
  write(
    join(admin, "tags.json"),
    `${JSON.stringify({ "admin-panel": { module: "tag/admin-panel.js", style: "tag/admin-panel.css", extends: null, uses: [], loads: [] } }, null, 2)}\n`,
  );
  write(join(admin, "tag", "admin-panel.css"), ":where(admin-panel) {}\n");
  write(
    join(admin, "tag", "admin-panel.js"),
    'import { defineComponent } from "@lightstart/light";\nimport T from "@lightstart/light/types";\n\nexport default defineComponent({ tag: "admin-panel", props: { status: T.string({ sync: "tool" }) } });\n',
  );
  write(join(admin, "app", "app.js"), 'import { defineApp } from "@lightstart/app";\n\nexport default defineApp({ name: "admin", host: "web" });\n');
  write(join(admin, "app", "routes.js"), 'export default { "/": { name: "admin-home", view: "admin-root" } };\n');
  write(
    join(admin, "app", "views", "admin-root.js"),
    'import View from "@lightstart/light";\nimport { html } from "@lightstart/light/html";\n\nclass AdminRoot extends View {\n  render() {\n    return html`<h1>Admin</h1>`;\n  }\n}\n\nView.register("admin-root", AdminRoot);\n',
  );

  const site = join(modules, "@example", "site");
  write(
    join(site, "package.json"),
    `${JSON.stringify({ name: "@example/site", version: "0.0.0", type: "module", light: { extension: "./extension.js" } }, null, 2)}\n`,
  );
  write(join(site, "extension.js"), 'import { defineExtension } from "@lightstart/app/extensions.ts";\n\nexport default defineExtension({ name: "site-tool" });\n');

  const devtools = join(modules, "@example", "devtools");
  write(
    join(devtools, "package.json"),
    `${JSON.stringify({ name: "@example/devtools", version: "0.0.0", type: "module", light: { admin: "./extension.js", devOnly: true } }, null, 2)}\n`,
  );
  write(join(devtools, "extension.js"), 'import { defineExtension } from "@lightstart/app/extensions.ts";\n\nexport default defineExtension({ name: "dev-tool" });\n');

  return project;
};

const main = async (): Promise<void> => {
  const project = projectWithAdmin();
  try {
    const site = await generate(project);
    ok("the project's own app generates", site !== null);
    if (site === null) return done();
    const siteManifest = readFileSync(site.manifest, "utf8");
    ok("the site imports the package declaring light.extension", siteManifest.includes('import extension0 from "@example/site/extension.js";'));
    ok("the site does not import the package declaring light.admin", !siteManifest.includes("@example/admin"));
    ok("the site defines no tag of the admin app's package", !existsSync(join(site.dir, "components.js")));

    const adminSource = join(project, "node_modules", "@example", "admin", "app");
    const admin = await generate(project, { app: { name: "admin", src: adminSource, extensionKey: "admin" } });
    ok("the separate app generates", admin !== null);
    if (admin === null) return done();

    eq("it writes into .light/admin", admin.dir, join(project, ".light", "admin"));
    ok("it writes the manifest and the entry", existsSync(join(admin.dir, "app.js")) && existsSync(join(admin.dir, "main.js")));
    eq("the project's own manifest was left untouched", readFileSync(site.manifest, "utf8"), siteManifest);

    const manifest = readFileSync(admin.manifest, "utf8");
    ok("the manifest imports the package's app with a path right from .light/admin", manifest.includes('import app from "../../node_modules/@example/admin/app/app.js";'));
    ok("it imports the package's routes", manifest.includes('import routes from "../../node_modules/@example/admin/app/routes.js";'));
    ok("it imports the package's view", manifest.includes('import "../../node_modules/@example/admin/app/views/admin-root.js";'));
    ok("the admin package's light.admin extension is imported", manifest.includes('import extension0 from "@example/admin/extension.js";'));
    ok("the dev-only admin extension is imported with dev", manifest.includes('"@example/devtools/extension.js"'));
    ok("the site's light.extension is not an admin extension", !manifest.includes("@example/site"));

    const components = join(admin.dir, "components.js");
    ok("the admin app's tags are defined in .light/admin/components.js", existsSync(components) && readFileSync(components, "utf8").includes('defineTag("admin-panel", adminPanel);'));
    ok("the site wrote no components file for them", !existsSync(join(site.dir, "components.js")));
    const styles = readFileSync(join(admin.dir, "components.css"), "utf8");
    ok("the admin app's stylesheet imports the theme from the project's node_modules", styles.includes('@import "../../node_modules/@lightstart/light/theme/theme.css";'));
    ok("its tag styles resolve from .light/admin/", styles.split("\n").filter((line) => line.startsWith("@import \"../") && !line.includes("./icons.css")).every((line) => line.startsWith('@import "../../node_modules/')));
    ok("the extension's tag with a sync: gives .light/admin/sync.js", existsSync(join(admin.dir, "sync.js")) && readFileSync(join(admin.dir, "sync.js"), "utf8").includes("View.use(syncPlugin);"));

    const release = await generate(project, { app: { name: "admin", src: adminSource, extensionKey: "admin" }, dev: false });
    ok("a release keeps the normal admin extension", release !== null && readFileSync(release.manifest, "utf8").includes("@example/admin/extension.js"));
    ok("a release leaves the dev-only admin extension out", release !== null && !readFileSync(release.manifest, "utf8").includes("@example/devtools"));

    const loaded = (await import(`${pathToFileURL(admin.manifest).href}?mtime=${String(Date.now())}`)) as { default: AppManifest };
    const opened = await openApp(loaded.default);
    try {
      ok("the generated admin manifest opens under node", opened.run !== null);
    } finally {
      await opened.stop();
    }
  } finally {
    rmSync(project, { recursive: true, force: true });
  }
  done();
};

await main();
