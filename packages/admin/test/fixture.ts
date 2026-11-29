/**
 * @file A temp project for the admin's tests: its own small app, a
 * `src/admin` config, and two fake tool packages under `node_modules`, one
 * declaring `light.admin` and one `devOnly`. Every light package the admin
 * and its tools need is linked from the checkout, as a linked project has it.
 */

import { mkdirSync, mkdtempSync, readFileSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const checkout = fileURLToPath(new URL("../../../", import.meta.url));
/** A light package's folder in the checkout, where its scope is dropped from the name. */
const packageDirOf = (name: string): string => join(checkout, "packages", name.replace("@lightstart/", ""));

const write = (path: string, content: string): void => {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content);
};

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

/** The light packages named, and every light package they depend on, each once. */
const closure = (seeds: readonly string[]): string[] => {
  const found: string[] = [];
  const seen = new Set<string>();
  const queue = [...seeds];
  while (queue.length > 0) {
    const name = queue.shift();
    if (name === undefined || seen.has(name)) continue;
    seen.add(name);
    const dir = packageDirOf(name);
    const pkg: unknown = JSON.parse(readFileSync(join(dir, "package.json"), "utf8"));
    if (!isRecord(pkg)) continue;
    found.push(name);
    const dependencies = isRecord(pkg["dependencies"]) ? pkg["dependencies"] : {};
    for (const dependency of Object.keys(dependencies)) if (dependency.startsWith("@lightstart/")) queue.push(dependency);
  }
  return found.sort();
};

const tool = (project: string): void => {
  const dir = join(project, "node_modules", "@example", "tool");
  write(
    join(dir, "package.json"),
    `${JSON.stringify({ name: "@example/tool", version: "0.0.0", type: "module", exports: { ".": "./extension.ts", "./*": "./*" }, dependencies: { "chart-fixture": "0.0.0" }, light: { admin: "./extension.ts", adminServer: "./server.js", tags: "tags.json" } }, null, 2)}\n`,
  );
  write(
    join(project, "node_modules", "chart-fixture", "package.json"),
    `${JSON.stringify({ name: "chart-fixture", version: "0.0.0", type: "module", exports: { ".": "./index.js" } }, null, 2)}\n`,
  );
  write(join(project, "node_modules", "chart-fixture", "index.js"), "export const chart = true;\n");
  write(
    join(dir, "extension.ts"),
    `import { defineExtension } from "@lightstart/app";
import { navigate } from "@lightstart/app/web";
import { adminCommands, adminHeader, adminSections } from "@lightstart/admin";

class ToolHeaderNote extends HTMLElement {
  connectedCallback() {
    this.textContent = "Tool header";
  }
}

if (customElements.get("tool-header-note") === undefined) customElements.define("tool-header-note", ToolHeaderNote);

export default defineExtension({
  name: "tool",
  fills: [
    adminSections.entry({ id: "tool", title: "Tool", icon: "wrench", path: "/tool" }),
    adminCommands.entry({ id: "tool-open", title: "Open tool", icon: "wrench", run: () => navigate("/tool") }),
    adminHeader.entry({ id: "tool-note", tag: "tool-header-note" }),
  ],
  routes: { "/tool": { name: "tool-page", view: "tool-page" } },
});
`,
  );
  write(
    join(dir, "server.js"),
    `import { defineAdminServer } from "@lightstart/admin/node";
import { App, text } from "@lightstart/server";

export default defineAdminServer((ctx) => new App().get("/ping", () => text("pong from " + ctx.name)));
`,
  );
  write(
    join(dir, "tags.json"),
    `${JSON.stringify({ "tool-page": { module: "views/tool-page.ts", style: null, extends: null, uses: ["lc-text"], loads: [] } }, null, 2)}\n`,
  );
  write(
    join(dir, "views", "tool-page.ts"),
    `import View from "@lightstart/light";
import { html } from "@lightstart/light/html";

class ToolPage extends View {
  render() {
    return html\`<lc-text level="2">Tool page</lc-text><lc-text>Filled by the fixture tool package.</lc-text>\`;
  }
}

export default ToolPage;
`,
  );
};

const devTool = (project: string): void => {
  const dir = join(project, "node_modules", "@example", "tool-dev");
  write(
    join(dir, "package.json"),
    `${JSON.stringify({ name: "@example/tool-dev", version: "0.0.0", type: "module", exports: { ".": "./extension.ts", "./*": "./*" }, light: { admin: "./extension.ts", devOnly: true } }, null, 2)}\n`,
  );
  write(
    join(dir, "extension.ts"),
    `import { defineExtension } from "@lightstart/app";

export default defineExtension({ name: "tool-dev", fills: [] });
`,
  );
};

/** Create a temp project and answer its folder; the caller removes it. */
export const createAdminProject = (): string => {
  const project = mkdtempSync(join(tmpdir(), "light-admin-project-"));
  const packages = closure(["@lightstart/app", "@lightstart/admin", "@lightstart/components", "@lightstart/build", "@lightstart/cli", "@lightstart/dev", "@lightstart/server", "@lightstart/test"]);
  const dependencies: Record<string, string> = {};
  for (const name of packages) {
    dependencies[name] = "workspace:*";
    const link = join(project, "node_modules", name);
    mkdirSync(dirname(link), { recursive: true });
    symlinkSync(realpathSync(packageDirOf(name)), link, "dir");
  }
  dependencies["@example/tool"] = "workspace:*";
  dependencies["@example/tool-dev"] = "workspace:*";
  write(
    join(project, "package.json"),
    `${JSON.stringify({ name: "admin-fixture-project", version: "0.0.0", private: true, type: "module", dependencies }, null, 2)}\n`,
  );
  write(join(project, "src", "app.ts"), 'import { defineApp } from "@lightstart/app";\n\nexport default defineApp({ name: "fixture-site", host: "web" });\n');
  write(
    join(project, "src", "admin.ts"),
    `import { defineAdmin } from "@lightstart/admin";

export default defineAdmin({ title: "Fixture admin", folders: ["content"], tools: { tool: { greeting: "hi" } } });
`,
  );
  write(
    join(project, "src", "admin", "project-tool.ts"),
    `import { defineExtension } from "@lightstart/app";
import { adminSections } from "@lightstart/admin";

import "./project-tool/project-page.ts";

export default defineExtension({
  name: "project-tool",
  fills: [adminSections.entry({ id: "project", title: "Project tool", icon: "folder", path: "/project" })],
  routes: { "/project": { name: "project-tool-page", view: "project-tool-page" } },
});
`,
  );
  write(
    join(project, "src", "admin", "project-tool.server.ts"),
    `import { defineAdminServer } from "@lightstart/admin/node";
import { App, text } from "@lightstart/server";

export default defineAdminServer((ctx) => new App().get("/hello", () => text("hello from " + ctx.name)));
`,
  );
  write(
    join(project, "src", "admin", "project-tool", "project-page.ts"),
    `import View from "@lightstart/light";
import { html } from "@lightstart/light/html";

class ProjectToolPage extends View {
  render() {
    return html\`<lc-text level="2">Project tool page</lc-text>\`;
  }
}

View.register("project-tool-page", ProjectToolPage);
`,
  );
  write(
    join(project, "src", "views", "app-root.ts"),
    `import View from "@lightstart/light";
import { html } from "@lightstart/light/html";

class AppRoot extends View {
  render() {
    return html\`<div id="site-page">The project's own page</div>\`;
  }
}

View.register("app-root", AppRoot);
`,
  );
  write(
    join(project, "index.html"),
    `<!doctype html>
<html lang="en">
<head><meta charset="utf-8" /><title>Fixture site</title></head>
<body><app-root></app-root><script type="module" src="/.light/main.ts"></script></body>
</html>
`,
  );
  mkdirSync(join(project, "content"), { recursive: true });
  tool(project);
  devTool(project);
  return project;
};
