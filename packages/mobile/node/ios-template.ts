/**
 * @file The iOS template and the files the config fills: copy the XcodeGen
 * project tree for `mobile:init`, and rewrite only the config-derived files for
 * `mobile:sync`, so a project's own edits survive.
 */

import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, sep } from "node:path";
import { fileURLToPath } from "node:url";
import type { ResolvedMobile } from "../index.ts";
import type { MobileAddon, MobileAddonIos, MobileAddonSwiftPackage } from "./addons.ts";

const TEMPLATE = join(dirname(fileURLToPath(import.meta.url)), "..", "templates", "ios");

const BINARY = /\.(png|jpg|jpeg|webp|gif|ico|pdf|zip|jar)$/;

const CONFIG_FILES = ["project.yml", "Sources/Addons.swift"];

const RESOURCES_MANIFEST = ".mobile-ios-resources.json";

/** The `mobile/ios` folder of a project. */
export const iosDir = (project: string): string => join(project, "mobile", "ios");

/** Where the built page lives inside the iOS shell. */
export const iosAssetsDir = (project: string): string => join(iosDir(project), "www");

const yaml = (value: string): string => JSON.stringify(value);

const urlSchemeOf = (appId: string): string => appId.toLowerCase().replace(/[^a-z0-9.+-]/g, "-") || "light";

const ORIENTATIONS: Record<string, string[]> = {
  portrait: ["UIInterfaceOrientationPortrait"],
  landscape: ["UIInterfaceOrientationLandscapeLeft", "UIInterfaceOrientationLandscapeRight"],
  any: ["UIInterfaceOrientationPortrait", "UIInterfaceOrientationLandscapeLeft", "UIInterfaceOrientationLandscapeRight"],
};

const sharePathOf = (mobile: ResolvedMobile): string => mobile.shareTarget?.[0]?.path ?? "";

const linkPrefixesToken = (mobile: ResolvedMobile): string => JSON.stringify(mobile.deepLinks ?? []);

const TEMPLATE_INFO = new Set([
  "CFBundleDisplayName",
  "CFBundleShortVersionString",
  "CFBundleVersion",
  "UILaunchScreen",
  "UISupportedInterfaceOrientations",
  "UISupportedInterfaceOrientations~ipad",
  "NSAppTransportSecurity",
  "CFBundleURLTypes",
  "LightUrlScheme",
  "LightBasePath",
  "LightSharePath",
  "LightLinkPrefixes",
]);

interface InfoEntry {
  key: string;
  value: string;
  owner: string;
}

const infoEntriesOf = (mobile: ResolvedMobile, addons: MobileAddon[]): InfoEntry[] => {
  const entries: InfoEntry[] = [];
  const seen = new Map<string, string>();
  const add = (key: string, value: string, owner: string): void => {
    if (TEMPLATE_INFO.has(key)) throw new Error(`${owner} sets ${key}, which the iOS shell template sets`);
    const known = seen.get(key);
    if (known !== undefined) throw new Error(`${owner} and ${known} both declare the Info.plist key ${key}`);
    seen.set(key, owner);
    entries.push({ key, value, owner });
  };
  for (const [key, value] of Object.entries(mobile.ios?.usage ?? {})) add(key, value, "src/mobile ios.usage");
  for (const [key, value] of Object.entries(mobile.ios?.info ?? {})) add(key, value, "src/mobile ios.info");
  for (const addon of addons) {
    for (const [key, value] of Object.entries(addon.ios?.info ?? {})) add(key, value, addon.package);
  }
  return entries;
};

const infoTokens = (mobile: ResolvedMobile, addons: MobileAddon[]): { usage: string; info: string } => {
  const usage: string[] = [];
  const info: string[] = [];
  const usageKeys = new Set(Object.keys(mobile.ios?.usage ?? {}));
  for (const entry of infoEntriesOf(mobile, addons)) {
    const line = `\n        ${entry.key}: ${yaml(entry.value)}`;
    if (usageKeys.has(entry.key)) usage.push(line);
    else info.push(line);
  }
  return { usage: usage.join(""), info: info.join("") };
};

const packageNameOf = (url: string): string => {
  const segment = url.replace(/\/+$/, "").split("/").pop() ?? "package";
  return segment.replace(/\.git$/, "") || "package";
};

interface Packages {
  packages: string;
  dependencies: string;
}

const packagesOf = (mobile: ResolvedMobile, addons: MobileAddon[]): Packages => {
  const byUrl = new Map<string, { addon: string; pkg: MobileAddonSwiftPackage; products: Set<string> }>();
  const names = new Map<string, string>();
  for (const addon of addons) {
    for (const pkg of addon.ios?.packages ?? []) {
      const known = byUrl.get(pkg.url);
      if (known !== undefined && (known.pkg.from !== pkg.from || known.pkg.exact !== pkg.exact))
        throw new Error(`${addon.package} and ${known.addon} pin ${pkg.url} to different versions`);
      const entry = known ?? { addon: addon.package, pkg, products: new Set<string>() };
      for (const product of pkg.products) entry.products.add(product);
      byUrl.set(pkg.url, entry);
      const name = packageNameOf(pkg.url);
      const owner = names.get(name);
      if (owner !== undefined && owner !== pkg.url) throw new Error(`${addon.package} and ${byUrl.get(owner)?.addon ?? owner} both name a Swift package ${name}`);
      names.set(name, pkg.url);
    }
  }
  const lines: string[] = [];
  const dependencies: string[] = [];
  if (byUrl.size > 0) lines.push("", "packages:");
  if (mobile.shareTarget !== undefined) dependencies.push("      - target: ShareExtension");
  for (const [url, { pkg, products }] of byUrl) {
    const name = packageNameOf(url);
    lines.push(`  ${name}:`, `    url: ${yaml(url)}`, pkg.exact !== undefined ? `    exactVersion: ${yaml(pkg.exact)}` : `    from: ${yaml(pkg.from ?? "")}`);
    for (const product of products) dependencies.push(`      - package: ${name}`, `        product: ${product}`);
  }
  return {
    packages: lines.join("\n"),
    dependencies: dependencies.length === 0 ? "" : `\n    dependencies:\n${dependencies.join("\n")}`,
  };
};

const shareTargetToken = (mobile: ResolvedMobile): string => {
  if (mobile.shareTarget === undefined) return "";
  return [
    "",
    "  ShareExtension:",
    "    type: app-extension",
    "    platform: iOS",
    "    sources: [ShareExtension]",
    "    info:",
    "      path: ShareExtension/Info.plist",
    "      properties:",
    `        CFBundleDisplayName: ${yaml(mobile.name)}`,
    "        CFBundleShortVersionString: $(MARKETING_VERSION)",
    "        CFBundleVersion: $(CURRENT_PROJECT_VERSION)",
    "        NSExtension:",
    "          NSExtensionPointIdentifier: com.apple.share-services",
    "          NSExtensionPrincipalClass: $(PRODUCT_MODULE_NAME).ShareViewController",
    "          NSExtensionAttributes:",
    "            NSExtensionActivationRule:",
    "              NSExtensionActivationSupportsText: true",
    "              NSExtensionActivationSupportsWebURLWithMaxCount: 1",
    "    settings:",
    "      base:",
    `        PRODUCT_BUNDLE_IDENTIFIER: ${mobile.appId}.share`,
    "        PRODUCT_NAME: ShareExtension",
    `        MARKETING_VERSION: ${yaml(mobile.version.name)}`,
    `        CURRENT_PROJECT_VERSION: ${mobile.version.code}`,
    '        SWIFT_VERSION: "5.0"',
    "        SKIP_INSTALL: YES",
  ].join("\n");
};

const entitlementsToken = (mobile: ResolvedMobile): string => {
  const hosts = [...new Set((mobile.deepLinks ?? []).map((link) => new URL(link).hostname))];
  if (hosts.length === 0) return "";
  return [
    "",
    "    entitlements:",
    "      path: App.entitlements",
    "      properties:",
    "        com.apple.developer.associated-domains:",
    ...hosts.map((host) => `          - applinks:${host}`),
  ].join("\n");
};

const tokensOf = (mobile: ResolvedMobile, addons: MobileAddon[]): Record<string, string> => {
  const info = infoTokens(mobile, addons);
  const packages = packagesOf(mobile, addons);
  return {
    APP_ID: mobile.appId,
    APP_ID_PREFIX: mobile.appId.split(".").slice(0, -1).join("."),
    APP_NAME: yaml(mobile.name),
    URL_SCHEME: urlSchemeOf(mobile.appId),
    VERSION_NAME: yaml(mobile.version.name),
    VERSION_CODE: String(mobile.version.code),
    IOS_ORIENTATIONS: JSON.stringify(ORIENTATIONS[mobile.orientation] ?? ORIENTATIONS["any"]),
    BASE_PATH: yaml(mobile.base),
    SHARE_PATH: yaml(sharePathOf(mobile)),
    IOS_LINK_PREFIXES: linkPrefixesToken(mobile),
    IOS_USAGE: info.usage,
    IOS_INFO: info.info,
    IOS_PACKAGES: packages.packages,
    IOS_TARGET_DEPENDENCIES: packages.dependencies,
    IOS_ENTITLEMENTS: entitlementsToken(mobile),
    IOS_SHARE_TARGET: shareTargetToken(mobile),
    IOS_ADDON_INSTANCES: addons.filter((addon) => addon.ios !== undefined).map((addon) => `${addon.ios?.entry ?? ""}()`).join(", "),
  };
};

const fill = (text: string, tokens: Record<string, string>): string => {
  let out = text;
  for (const [token, value] of Object.entries(tokens)) out = out.replaceAll(`__${token}__`, value);
  return out;
};

const render = (relative: string, tokens: Record<string, string>): string => fill(readFileSync(join(TEMPLATE, relative), "utf8"), tokens);

const walk = (source: string, target: string, tokens: Record<string, string>, relative = ""): void => {
  for (const entry of readdirSync(join(source, relative))) {
    const next = relative === "" ? entry : `${relative}/${entry}`;
    const from = join(source, next);
    const to = join(target, next);
    if (statSync(from).isDirectory()) {
      mkdirSync(to, { recursive: true });
      walk(source, target, tokens, next);
      continue;
    }
    mkdirSync(dirname(to), { recursive: true });
    if (BINARY.test(entry)) cpSync(from, to);
    else writeFileSync(to, render(next, tokens), "utf8");
  }
};

/** The files under a project's iOS resources folder, refusing a missing folder and any path that leaves it. */
export const iosResourceFilesOf = (project: string, resources: string): string[] => {
  const root = join(project, resources);
  if (!existsSync(root) || !statSync(root).isDirectory()) throw new Error(`ios.resources "${resources}" is not a folder in the project`);
  const realRoot = realpathSync(root);
  const out: string[] = [];
  const visit = (dir: string, relative: string): void => {
    for (const entry of readdirSync(dir)) {
      const absolute = join(dir, entry);
      const next = relative === "" ? entry : `${relative}/${entry}`;
      const real = realpathSync(absolute);
      if (!real.startsWith(`${realRoot}${sep}`)) throw new Error(`ios.resources "${resources}" has ${next}, which escapes the folder`);
      if (statSync(absolute).isDirectory()) visit(absolute, next);
      else out.push(next);
    }
  };
  visit(root, "");
  out.sort();
  return out;
};

const trackedResources = (project: string): string[] => {
  const path = join(iosDir(project), RESOURCES_MANIFEST);
  if (!existsSync(path)) return [];
  try {
    const value: unknown = JSON.parse(readFileSync(path, "utf8"));
    return Array.isArray(value) && value.every((entry) => typeof entry === "string") ? (value as string[]) : [];
  } catch {
    return [];
  }
};

const pruneParents = (from: string, stop: string): void => {
  let dir = dirname(from);
  while (dir.startsWith(stop) && dir !== stop) {
    try {
      if (readdirSync(dir).length > 0) return;
      rmSync(dir, { recursive: true, force: true });
    } catch {
      return;
    }
    dir = dirname(dir);
  }
};

/** Copy a project's iOS resources over the scaffold, removing the files it tracked from an earlier sync. */
export const writeIosResources = (project: string, resources: string, files: string[]): void => {
  const target = iosDir(project);
  for (const relative of trackedResources(project)) {
    const file = join(target, relative);
    if (!existsSync(file)) continue;
    rmSync(file, { force: true });
    pruneParents(file, target);
  }
  for (const relative of files) {
    const to = join(target, relative);
    mkdirSync(dirname(to), { recursive: true });
    cpSync(join(project, resources, relative), to);
  }
  writeFileSync(join(target, RESOURCES_MANIFEST), `${JSON.stringify(files, null, 2)}\n`, "utf8");
};

const writeShareExtension = (project: string, mobile: ResolvedMobile): void => {
  const target = join(iosDir(project), "ShareExtension");
  if (mobile.shareTarget === undefined) {
    rmSync(target, { recursive: true, force: true });
    return;
  }
  mkdirSync(target, { recursive: true });
  const tokens = { URL_SCHEME: urlSchemeOf(mobile.appId) };
  for (const entry of readdirSync(join(TEMPLATE, "ShareExtension"))) {
    writeFileSync(join(target, entry), render(`ShareExtension/${entry}`, tokens), "utf8");
  }
};

const addonsDir = (project: string): string => join(iosDir(project), "Sources", "Addons");

const writeAddonSources = (project: string, addons: MobileAddon[]): void => {
  const target = addonsDir(project);
  rmSync(target, { recursive: true, force: true });
  mkdirSync(target, { recursive: true });
  const owners = new Map<string, string>();
  for (const addon of addons) {
    const ios: MobileAddonIos | undefined = addon.ios;
    if (ios === undefined) continue;
    const sourceDir = join(addon.dir, ios.sources);
    for (const entry of readdirSync(sourceDir)) {
      if (!entry.endsWith(".swift") || !statSync(join(sourceDir, entry)).isFile()) continue;
      const owner = owners.get(entry);
      if (owner !== undefined) throw new Error(`Add-ons ${owner} and ${addon.package} both ship ${entry}; rename one of them`);
      owners.set(entry, addon.package);
      cpSync(join(sourceDir, entry), join(target, entry));
    }
  }
};

/** Write the whole iOS shell into `mobile/ios`, applying the config and the discovered add-ons. */
export const writeIos = (project: string, mobile: ResolvedMobile, addons: MobileAddon[] = []): void => {
  const resources = mobile.ios?.resources === undefined ? [] : iosResourceFilesOf(project, mobile.ios.resources);
  const target = iosDir(project);
  mkdirSync(target, { recursive: true });
  walk(TEMPLATE, target, tokensOf(mobile, addons));
  mkdirSync(iosAssetsDir(project), { recursive: true });
  writeAddonSources(project, addons);
  writeShareExtension(project, mobile);
  if (mobile.ios?.resources !== undefined) writeIosResources(project, mobile.ios.resources, resources);
  else if (trackedResources(project).length > 0) writeIosResources(project, "", []);
};

/** Rewrite only the files the config feeds, leaving the project's other edits alone, and sync the add-ons. */
export const rewriteIos = (project: string, mobile: ResolvedMobile, addons: MobileAddon[] = []): void => {
  const resources = mobile.ios?.resources === undefined ? [] : iosResourceFilesOf(project, mobile.ios.resources);
  const target = iosDir(project);
  const tokens = tokensOf(mobile, addons);
  for (const relative of CONFIG_FILES) {
    mkdirSync(dirname(join(target, relative)), { recursive: true });
    writeFileSync(join(target, relative), render(relative, tokens), "utf8");
  }
  mkdirSync(iosAssetsDir(project), { recursive: true });
  writeAddonSources(project, addons);
  writeShareExtension(project, mobile);
  if (mobile.ios?.resources !== undefined) writeIosResources(project, mobile.ios.resources, resources);
  else if (trackedResources(project).length > 0) writeIosResources(project, "", []);
};
