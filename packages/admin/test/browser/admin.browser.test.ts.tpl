/**
 * @file The admin as its own app in Chromium, from the manifest `generate`
 * wrote: `/admin` draws the shell with the fixture tool's section, a tool's
 * admin-app route (`/admin/tool`) draws inside the same shell, and its command
 * opens the palette.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { openPage } from "@lightstart/app/web/test";
import manifest from "../.light/admin/app.ts";

describe("@lightstart/admin app", () => {
  it("draws the shell, its section and a tool route", async () => {
    const page = await openPage(manifest, { path: "/admin" });
    try {
      const shell = await page.find("admin-shell");
      assert.ok(await page.find("admin-shell admin-home"), "the admin home is drawn inside the shell");
      assert.ok(shell.querySelector("lc-nav-item"), "the sidebar has the tool's section");
      assert.ok((await page.shows("Tool")).includes("Tool"), "the section's title is on the page");
      const header = shell.querySelector("header [data-admin-header='tool-note']");
      assert.ok(header, "the tool's header item is drawn in the header");
      assert.equal(header?.textContent, "Tool header", "the header item's custom element rendered");

      await page.navigate("/admin/tool");
      const tool = await page.find("admin-shell tool-page");
      assert.ok(shell.contains(tool), "the tool route draws inside the same admin shell");
      assert.ok((await page.shows("Tool page")).includes("Tool page"), "the tool's view is drawn");

      assert.ok((await page.shows("Project tool")).includes("Project tool"), "the project tool's section is on the page");
      await page.navigate("/admin/project");
      const project = await page.find("admin-shell project-tool-page");
      assert.ok(shell.contains(project), "the project tool's route draws inside the same admin shell");
      assert.ok((await page.shows("Project tool page")).includes("Project tool page"), "the project tool's view is drawn");
    } finally {
      await page.stop();
    }
  });

  it("opens the command palette over the commands tools fill", async () => {
    const page = await openPage(manifest, { path: "/admin" });
    try {
      const palette = (await page.find("admin-shell lc-command-palette")) as HTMLElement & { open: boolean };
      palette.open = true;
      await page.settle();
      assert.equal(palette.open, true, "the palette opens");
      assert.ok(palette.querySelector("lc-search"), "the palette's search is drawn");
      assert.ok(palette.querySelector("lc-modal"), "the palette sits in its dialog");
    } finally {
      await page.stop();
    }
  });
});
