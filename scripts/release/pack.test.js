import assert from "node:assert/strict";
import { test } from "node:test";
import { checkPackedManifest, normalizeBaseUrl, rewriteDependencyUrls, tarballFileName } from "./pack.js";

const versions = {
  "@lightstart/light": "0.1.0",
  "@lightstart/app": "0.1.0",
  "@lightstart/cli": "0.1.0",
};

test("rewrites @lightstart dependencies in all dependency fields", () => {
  const manifest = {
    name: "@lightstart/app",
    version: "0.1.0",
    dependencies: {
      "@lightstart/light": "workspace:*",
      "some-third-party": "^1.2.3",
    },
    peerDependencies: {
      "@lightstart/cli": "^0.1.0",
      "typescript": "^6.0.3",
    },
    optionalDependencies: {
      "@lightstart/light": "workspace:*",
    },
  };
  const rewritten = rewriteDependencyUrls(manifest, "https://example.invalid/releases/v0.1.0", versions);
  assert.deepEqual(rewritten.dependencies, {
    "@lightstart/light": "https://example.invalid/releases/v0.1.0/lightstart-light-0.1.0.tgz",
    "some-third-party": "^1.2.3",
  });
  assert.deepEqual(rewritten.peerDependencies, {
    "@lightstart/cli": "https://example.invalid/releases/v0.1.0/lightstart-cli-0.1.0.tgz",
    typescript: "^6.0.3",
  });
  assert.deepEqual(rewritten.optionalDependencies, {
    "@lightstart/light": "https://example.invalid/releases/v0.1.0/lightstart-light-0.1.0.tgz",
  });
  assert.equal(manifest.dependencies["@lightstart/light"], "workspace:*");
});

test("tolerates a trailing slash on the base URL", () => {
  const rewritten = rewriteDependencyUrls(
    { name: "@lightstart/app", dependencies: { "@lightstart/light": "workspace:*" } },
    "http://127.0.0.1:1234/",
    versions,
  );
  assert.equal(rewritten.dependencies["@lightstart/light"], "http://127.0.0.1:1234/lightstart-light-0.1.0.tgz");
  assert.equal(normalizeBaseUrl("http://127.0.0.1:1234///"), "http://127.0.0.1:1234");
});

test("rejects a dependency on a package that is not public", () => {
  assert.throws(
    () => rewriteDependencyUrls(
      { name: "@lightstart/app", dependencies: { "@lightstart/native": "workspace:*" } },
      "https://example.invalid/x",
      versions,
    ),
    /depends on @lightstart\/native, which is not a public package/,
  );
});

test("checks packed manifests in URL mode", () => {
  const baseUrl = "https://example.invalid/x";
  checkPackedManifest({
    name: "@lightstart/app",
    dependencies: {
      "@lightstart/light": `${baseUrl}/${tarballFileName({ name: "@lightstart/light", version: "0.1.0" })}`,
      "some-third-party": "^1.2.3",
    },
  }, { baseUrl, versions, privateNames: new Set(["@lightstart/native"]) });
  assert.throws(
    () => checkPackedManifest({ name: "@lightstart/app", dependencies: { "@lightstart/light": "0.1.0" } }, { baseUrl, versions, privateNames: new Set() }),
    /leaves @lightstart\/light: 0.1.0 without a release URL/,
  );
  assert.throws(
    () => checkPackedManifest({ name: "@lightstart/app", dependencies: { "@lightstart/light": "workspace:*" } }, { baseUrl, versions, privateNames: new Set() }),
    /keeps @lightstart\/light: workspace:\*/,
  );
  assert.throws(
    () => checkPackedManifest({ name: "@lightstart/app", peerDependencies: { "@lightstart/native": `${baseUrl}/lightstart-native-0.1.0.tgz` } }, { baseUrl, versions, privateNames: new Set(["@lightstart/native"]) }),
    /depends on private package @lightstart\/native/,
  );
});
