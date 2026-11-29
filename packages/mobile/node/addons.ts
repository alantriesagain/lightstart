/**
 * @file Discover the Android add-ons a project depends on: a package whose
 * `package.json` carries `light.android` ships Kotlin sources the generated
 * shell compiles and dispatches to. A project may opt one out with
 * `defineMobile({ addons: { disable: [...] } })`.
 */

import { existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import type { MobileAddonsConfig } from "../index.ts";

/** One `<uses-permission>` an add-on needs, with Android's optional maximum API and flags. */
export interface MobileAddonPermission {
  name: string;
  maxSdkVersion?: number;
  usesPermissionFlags?: string;
}

/** One `<uses-feature>` an add-on needs. */
export interface MobileAddonFeature {
  name: string;
  required?: boolean;
}

/** One `<service>` an add-on declares, as a class name in its own Kotlin sources. */
export interface MobileAddonService {
  name: string;
  foregroundServiceType?: string;
  exported?: boolean;
  /** Intent actions the service answers, written as one `<intent-filter>` inside it (`com.google.firebase.MESSAGING_EVENT`). */
  actions?: string[];
}

/** A Swift package an iOS add-on links, as `project.yml` writes it. */
export interface MobileAddonSwiftPackage {
  url: string;
  from?: string;
  exact?: string;
  products: string[];
}

/** A package's `light.ios` declaration, as read and validated. */
export interface MobileAddonIos {
  sources: string;
  entry: string;
  packages: MobileAddonSwiftPackage[];
  info: Record<string, string>;
}

/** A package's Android and/or iOS declaration, as read and validated. */
export interface MobileAddon {
  package: string;
  dir: string;
  sources: string;
  entry: string;
  permissions: MobileAddonPermission[];
  features: MobileAddonFeature[];
  services: MobileAddonService[];
  dependencies: string[];
  ios?: MobileAddonIos;
}

/** The permissions, features and services the add-ons together ask the manifest for. */
export interface AddonUses {
  permissions: MobileAddonPermission[];
  features: MobileAddonFeature[];
  services: MobileAddonService[];
}

/** Android's foreground service types, the values `android:foregroundServiceType` accepts. */
const FOREGROUND_SERVICE_TYPES = [
  "camera",
  "connectedDevice",
  "dataSync",
  "location",
  "mediaPlayback",
  "mediaProjection",
  "microphone",
  "phoneCall",
  "remoteMessaging",
  "shortService",
  "specialUse",
  "systemExempted",
  "health",
];

const FLAGS = /^[A-Za-z]+(?:\|[A-Za-z]+)*$/;
const CLASS_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;

/** What discovery found, plus the warnings the commands print. */
export interface AddonDiscovery {
  addons: MobileAddon[];
  warnings: string[];
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

const readJson = (path: string): Record<string, unknown> | null => {
  try {
    const value: unknown = JSON.parse(readFileSync(path, "utf8"));
    return isRecord(value) ? value : null;
  } catch {
    return null;
  }
};

const nonEmpty = (value: unknown): value is string => typeof value === "string" && value.trim() !== "";

const permissionOf = (value: unknown, addon: string, index: number): MobileAddonPermission => {
  if (typeof value === "string") {
    if (!nonEmpty(value)) throw new Error(`${addon} has light.android.permissions[${index}] that is empty; give an Android permission name`);
    return { name: value };
  }
  if (!isRecord(value)) throw new Error(`${addon} has light.android.permissions[${index}] that is not a string or an object; use { name, maxSdkVersion? }`);
  const name = value["name"];
  if (!nonEmpty(name)) throw new Error(`${addon} has light.android.permissions[${index}].name that is not a permission name`);
  const maxSdkVersion = value["maxSdkVersion"];
  if (maxSdkVersion !== undefined && (typeof maxSdkVersion !== "number" || !Number.isInteger(maxSdkVersion) || maxSdkVersion <= 0))
    throw new Error(`${addon} has light.android.permissions[${index}].maxSdkVersion that is not a positive integer`);
  const usesPermissionFlags = value["usesPermissionFlags"];
  if (usesPermissionFlags !== undefined && (typeof usesPermissionFlags !== "string" || !FLAGS.test(usesPermissionFlags)))
    throw new Error(`${addon} has light.android.permissions[${index}].usesPermissionFlags that is not a "|"-separated list of flag names`);
  const permission: MobileAddonPermission = { name };
  if (maxSdkVersion !== undefined) permission.maxSdkVersion = maxSdkVersion;
  if (usesPermissionFlags !== undefined) permission.usesPermissionFlags = usesPermissionFlags;
  return permission;
};

const ACTION_NAME = /^[A-Za-z_][A-Za-z0-9_]*(\.[A-Za-z_][A-Za-z0-9_]*)+$/;

const serviceOf = (value: unknown, addon: string, index: number): MobileAddonService => {
  if (!isRecord(value)) throw new Error(`${addon} has light.android.services[${index}] that is not an object; use { name, foregroundServiceType?, exported?, actions? }`);
  const name = value["name"];
  if (!nonEmpty(name) || !CLASS_NAME.test(name))
    throw new Error(`${addon} has light.android.services[${index}].name that is not a Kotlin class name`);
  const foregroundServiceType = value["foregroundServiceType"];
  if (foregroundServiceType !== undefined) {
    if (typeof foregroundServiceType !== "string" || foregroundServiceType === "" || !foregroundServiceType.split("|").every((type) => FOREGROUND_SERVICE_TYPES.includes(type)))
      throw new Error(
        `${addon} has light.android.services[${index}].foregroundServiceType that is not a "|"-separated set of Android foreground service types (${FOREGROUND_SERVICE_TYPES.join(", ")})`,
      );
  }
  const exported = value["exported"];
  if (exported !== undefined && typeof exported !== "boolean")
    throw new Error(`${addon} has light.android.services[${index}].exported that is not a boolean`);
  const actions = value["actions"];
  if (actions !== undefined && (!Array.isArray(actions) || actions.length === 0 || !actions.every((action) => typeof action === "string" && ACTION_NAME.test(action))))
    throw new Error(`${addon} has light.android.services[${index}].actions that is not a list of intent action names (com.example.ACTION)`);
  const service: MobileAddonService = { name };
  if (foregroundServiceType !== undefined) service.foregroundServiceType = foregroundServiceType;
  if (exported !== undefined) service.exported = exported;
  if (actions !== undefined) service.actions = actions as string[];
  return service;
};

const featureOf = (value: unknown, addon: string, index: number): MobileAddonFeature => {
  if (!isRecord(value)) throw new Error(`${addon} has light.android.features[${index}] that is not an object; use { name, required? }`);
  const name = value["name"];
  if (!nonEmpty(name)) throw new Error(`${addon} has light.android.features[${index}].name that is not a feature name`);
  const required = value["required"];
  if (required !== undefined && typeof required !== "boolean")
    throw new Error(`${addon} has light.android.features[${index}].required that is not a boolean`);
  const feature: MobileAddonFeature = { name };
  if (required !== undefined) feature.required = required;
  return feature;
};

const listOf = <T>(value: unknown, addon: string, field: string, item: (entry: unknown, index: number) => T): T[] => {
  if (value === undefined) return [];
  if (!Array.isArray(value)) throw new Error(`${addon} has light.android.${field} that is not a list`);
  return value.map((entry, index) => item(entry, index));
};

const sourceFolderOf = (pkg: string, dir: string, block: string, value: Record<string, unknown>, fallback: string): string => {
  const sources = value["sources"] ?? fallback;
  if (!nonEmpty(sources) || sources.startsWith("/") || sources.split("/").includes(".."))
    throw new Error(`${pkg} has light.${block}.sources that is not a folder relative to the package`);
  const sourceDir = join(dir, sources);
  if (!existsSync(sourceDir) || !statSync(sourceDir).isDirectory())
    throw new Error(`${pkg} has light.${block}.sources "${sources}" that is not a folder`);
  return sources;
};

const entryOf = (pkg: string, block: string, value: Record<string, unknown>, label: string): string => {
  const entry = value["entry"];
  if (!nonEmpty(entry) || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(entry))
    throw new Error(`${pkg} has light.${block}.entry that is not a ${label} class name`);
  return entry;
};

interface AndroidFields {
  sources: string;
  entry: string;
  permissions: MobileAddonPermission[];
  features: MobileAddonFeature[];
  services: MobileAddonService[];
  dependencies: string[];
}

const androidOf = (pkg: string, dir: string, value: unknown): AndroidFields => {
  if (!isRecord(value)) throw new Error(`${pkg} has light.android that is not an object; declare sources, entry, permissions, features, services or dependencies`);
  const sources = sourceFolderOf(pkg, dir, "android", value, "android");
  const entry = entryOf(pkg, "android", value, "Kotlin");
  const dependencies = listOf(value["dependencies"], pkg, "dependencies", (dependency, index) => {
    if (!nonEmpty(dependency)) throw new Error(`${pkg} has light.android.dependencies[${index}] that is not a Gradle coordinate`);
    return dependency;
  });
  return {
    sources,
    entry,
    permissions: listOf(value["permissions"], pkg, "permissions", (permission, index) => permissionOf(permission, pkg, index)),
    features: listOf(value["features"], pkg, "features", (feature, index) => featureOf(feature, pkg, index)),
    services: listOf(value["services"], pkg, "services", (service, index) => serviceOf(service, pkg, index)),
    dependencies,
  };
};

const SWIFT_VERSION = /^\d+\.\d+\.\d+$/;
const INFO_KEY = /^[A-Za-z][A-Za-z0-9_]*$/;

const packageOf = (pkg: string, value: unknown, index: number): MobileAddonSwiftPackage => {
  if (!isRecord(value)) throw new Error(`${pkg} has light.ios.packages[${index}] that is not an object; use { url, from | exact, products }`);
  const url = value["url"];
  if (!nonEmpty(url) || !/^https:\/\//.test(url)) throw new Error(`${pkg} has light.ios.packages[${index}].url that is not an https git URL`);
  const from = value["from"];
  const exact = value["exact"];
  if (from !== undefined && (typeof from !== "string" || !SWIFT_VERSION.test(from)))
    throw new Error(`${pkg} has light.ios.packages[${index}].from that is not x.y.z`);
  if (exact !== undefined && (typeof exact !== "string" || !SWIFT_VERSION.test(exact)))
    throw new Error(`${pkg} has light.ios.packages[${index}].exact that is not x.y.z`);
  if (from === undefined && exact === undefined)
    throw new Error(`${pkg} has light.ios.packages[${index}] with neither from nor exact; give a version`);
  if (from !== undefined && exact !== undefined)
    throw new Error(`${pkg} has light.ios.packages[${index}] with both from and exact; keep one`);
  const products = value["products"];
  if (!Array.isArray(products) || products.length === 0 || products.some((product) => !nonEmpty(product)))
    throw new Error(`${pkg} has light.ios.packages[${index}].products that is not a non-empty list of product names`);
  const entry: MobileAddonSwiftPackage = { url, products: products as string[] };
  if (from !== undefined) entry.from = from;
  if (exact !== undefined) entry.exact = exact;
  return entry;
};

const iosOf = (pkg: string, dir: string, value: unknown): MobileAddonIos => {
  if (!isRecord(value)) throw new Error(`${pkg} has light.ios that is not an object; declare sources, entry, packages or info`);
  const sources = sourceFolderOf(pkg, dir, "ios", value, "ios");
  const entry = entryOf(pkg, "ios", value, "Swift");
  const packages = listOf(value["packages"], pkg, "packages", (item, index) => packageOf(pkg, item, index));
  const infoValue = value["info"];
  const info: Record<string, string> = {};
  if (infoValue !== undefined) {
    if (!isRecord(infoValue)) throw new Error(`${pkg} has light.ios.info that is not an object of Info.plist keys to strings`);
    for (const [key, text] of Object.entries(infoValue)) {
      if (!INFO_KEY.test(key)) throw new Error(`${pkg} has light.ios.info.${key}, which is not an Info.plist key`);
      if (typeof text !== "string") throw new Error(`${pkg} has light.ios.info.${key} that is not a string`);
      info[key] = text;
    }
  }
  return { sources, entry, packages, info };
};

const addonOf = (pkg: string, dir: string, light: Record<string, unknown>, platform: "android" | "ios"): MobileAddon => {
  const android = platform === "android" ? androidOf(pkg, dir, light["android"]) : null;
  const ios = platform === "ios" ? iosOf(pkg, dir, light["ios"]) : null;
  const addon: MobileAddon = {
    package: pkg,
    dir,
    sources: android?.sources ?? "android",
    entry: android?.entry ?? "",
    permissions: android?.permissions ?? [],
    features: android?.features ?? [],
    services: android?.services ?? [],
    dependencies: android?.dependencies ?? [],
  };
  if (ios !== null) addon.ios = ios;
  return addon;
};

const dependenciesOf = (project: string): string[] => {
  const manifest = readJson(join(project, "package.json"));
  const dependencies = manifest?.["dependencies"];
  return isRecord(dependencies) ? Object.keys(dependencies).sort() : [];
};

const samePermission = (a: MobileAddonPermission, b: MobileAddonPermission): boolean =>
  a.name === b.name && a.maxSdkVersion === b.maxSdkVersion && a.usesPermissionFlags === b.usesPermissionFlags;

const sameService = (a: MobileAddonService, b: MobileAddonService): boolean =>
  a.name === b.name && a.foregroundServiceType === b.foregroundServiceType && a.exported === b.exported && (a.actions ?? []).join(" ") === (b.actions ?? []).join(" ");

/**
 * Merge what the add-ons ask the manifest for, keeping each name once. Two
 * add-ons that declare one permission with different flags or `maxSdkVersion`,
 * or one service name, are an error naming both packages.
 */
export const mergeAddonUses = (addons: MobileAddon[]): AddonUses => {
  const permissions: MobileAddonPermission[] = [];
  const permissionOwners = new Map<string, { addon: string; permission: MobileAddonPermission }>();
  const features: MobileAddonFeature[] = [];
  const featureOwners = new Map<string, string>();
  const services: MobileAddonService[] = [];
  const serviceOwners = new Map<string, { addon: string; service: MobileAddonService }>();
  for (const addon of addons) {
    for (const permission of addon.permissions) {
      const owner = permissionOwners.get(permission.name);
      if (owner === undefined) {
        permissionOwners.set(permission.name, { addon: addon.package, permission });
        permissions.push(permission);
        continue;
      }
      if (!samePermission(owner.permission, permission))
        throw new Error(`Add-ons ${owner.addon} and ${addon.package} both declare ${permission.name} with different flags or maxSdkVersion; make their declarations equal`);
    }
    for (const feature of addon.features) {
      if (featureOwners.has(feature.name)) continue;
      featureOwners.set(feature.name, addon.package);
      features.push(feature);
    }
    for (const service of addon.services) {
      const owner = serviceOwners.get(service.name);
      if (owner === undefined) {
        serviceOwners.set(service.name, { addon: addon.package, service });
        services.push(service);
        continue;
      }
      if (owner.addon !== addon.package)
        throw new Error(`Add-ons ${owner.addon} and ${addon.package} both declare service ${service.name}; rename one of them`);
      if (!sameService(owner.service, service))
        throw new Error(`${addon.package} declares service ${service.name} twice with different settings; make its declarations equal`);
    }
  }
  return { permissions, features, services };
};

/**
 * Read the project's `dependencies`, keep those whose package declares the
 * asked platform's block, sort them by package name, and validate each
 * declaration. A disabled name that names no discovered add-on is returned as
 * a warning.
 */
export const discoverAddons = (project: string, options: MobileAddonsConfig = {}, platform: "android" | "ios" = "android"): AddonDiscovery => {
  const addons: MobileAddon[] = [];
  for (const pkg of dependenciesOf(project)) {
    const dir = join(project, "node_modules", ...pkg.split("/"));
    const manifest = readJson(join(dir, "package.json"));
    const light = manifest?.["light"];
    if (!isRecord(light) || light[platform] === undefined) continue;
    addons.push(addonOf(pkg, dir, light, platform));
  }
  addons.sort((a, b) => a.package.localeCompare(b.package));
  const disabled = new Set(options.disable ?? []);
  const warnings: string[] = [];
  for (const name of disabled) {
    if (!addons.some((addon) => addon.package === name))
      warnings.push(`addons.disable names ${name}, which is not a discovered ${platform === "ios" ? "iOS" : "Android"} add-on`);
  }
  const enabled = addons.filter((addon) => !disabled.has(addon.package));
  if (platform === "android") mergeAddonUses(enabled);
  return { addons: enabled, warnings };
};
