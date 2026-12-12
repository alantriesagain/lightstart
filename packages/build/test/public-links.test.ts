// node-only
/**
 * @file `public/` copied through symbolic links: a folder linked from outside the app ships its
 * files under the link's name, a linked file ships its bytes, and a link back into a folder being
 * copied is skipped rather than followed forever.
 */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { build } from "../build.ts";
import { done, eq, ok } from "@lightstart/test/assert.ts";

const main = async (): Promise<void> => {
  const dir = mkdtempSync(join(tmpdir(), "light-build-links-"));
  try {
    const root = join(dir, "app");
    const shared = join(dir, "shared");
    mkdirSync(join(root, "public"), { recursive: true });
    mkdirSync(join(shared, "deep"), { recursive: true });
    writeFileSync(join(root, "index.html"), "<!doctype html><title>links</title>\n");
    writeFileSync(join(shared, "a.svg"), "<svg/>");
    writeFileSync(join(shared, "deep", "b.txt"), "b");
    symlinkSync(shared, join(root, "public", "cards"));
    symlinkSync(join(shared, "a.svg"), join(root, "public", "one.svg"));
    symlinkSync(join(root, "public"), join(root, "public", "loop"));
    symlinkSync(join(dir, "missing"), join(root, "public", "dangling"));

    const report = await build({ root, outDir: "dist", flat: true, minify: false });
    const out = join(root, "dist");
    eq("a linked folder's file ships under the link", readFileSync(join(out, "cards", "a.svg"), "utf8"), "<svg/>");
    eq("a linked folder ships its subfolders", readFileSync(join(out, "cards", "deep", "b.txt"), "utf8"), "b");
    eq("a linked file ships its bytes", readFileSync(join(out, "one.svg"), "utf8"), "<svg/>");
    ok("a link back into public/ is not followed", !existsSync(join(out, "loop")));
    ok("a dangling link is skipped", !existsSync(join(out, "dangling")));
    ok("the report lists the linked files", report.files.some((file) => file.path === "cards/deep/b.txt"));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  done();
};

await main();
