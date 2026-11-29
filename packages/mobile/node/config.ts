/**
 * @file Read a project's `src/mobile.ts` or `.js` and `src/app.ts` or `.js`
 * the way the app generator reads them: without their views, and with an error
 * naming both files when a project has both languages.
 */

import { existsSync } from "node:fs";
import { basename, join } from "node:path";
import { pathToFileURL } from "node:url";
import { isOrientation, type MobileAddonsConfig, type MobileConfig, type MobilePermission, type MobileResultTarget, type MobileShareTarget, type ResolvedMobile, type ResolvedMobileIos } from "../index.ts";

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

const sourcePathOf = (project: string, name: string): string | null => {
  const ts = join(project, "src", `${name}.ts`);
  const js = join(project, "src", `${name}.js`);
  const hasTs = existsSync(ts);
  const hasJs = existsSync(js);
  if (hasTs && hasJs) throw new Error(`The app has both src/${name}.ts and src/${name}.js; keep one of them`);
  if (hasTs) return ts;
  if (hasJs) return js;
  return null;
};

/** The project's `src/mobile.ts` or `.js`; null when it has none, an error naming both when it has both. */
export const mobilePathOf = (project: string): string | null => sourcePathOf(project, "mobile");

/** The project's `src/app.ts` or `.js`; null when it has none, an error naming both when it has both. */
export const appPathOf = (project: string): string | null => sourcePathOf(project, "app");

const load = async (path: string): Promise<unknown> => (await import(`${pathToFileURL(path).href}?mtime=${String(Date.now())}`) as { default?: unknown }).default;

const configOf = (value: unknown, path: string): MobileConfig => {
  if (!isRecord(value)) throw new Error(`${path} default-exports no mobile config; use defineMobile({ ... })`);
  const appId = value["appId"];
  if (typeof appId !== "string" || appId.trim() === "") throw new Error(`${path} has no appId; defineMobile({ appId: "com.example.app", ... })`);
  const orientation = value["orientation"];
  if (orientation !== undefined && !isOrientation(orientation)) throw new Error(`${path} has orientation ${JSON.stringify(orientation)}; use "portrait", "landscape" or "any"`);
  return value as unknown as MobileConfig;
};

/** The config `src/mobile` default-exports, or null when the project has no `src/mobile`; an import that throws is the caller's error. */
export const readMobile = async (project: string): Promise<MobileConfig | null> => {
  const path = mobilePathOf(project);
  if (path === null) return null;
  return configOf(await load(path), path);
};

/** The app fields the shell defaults to: its name, its title and its deploy base. */
export interface AppIdentity {
  name: string;
  title?: string;
  base: string;
}

const normalizeBase = (value: string): string => {
  const trimmed = value.replace(/\/+$/, "");
  if (trimmed === "" || trimmed === "/") return "";
  return trimmed.startsWith("/") ? trimmed : `/${trimmed}`;
};

const baseOf = (config: Record<string, unknown>): string => {
  if (typeof config["base"] === "string") return normalizeBase(config["base"]);
  if (typeof config["url"] === "string") {
    try {
      return normalizeBase(new URL(config["url"]).pathname);
    } catch {
      return "";
    }
  }
  return "";
};

/** Read `src/app` for the shell's defaults; the folder's name when the project has no app module. */
export const appIdentityOf = async (project: string): Promise<AppIdentity> => {
  const path = appPathOf(project);
  if (path === null) return { name: basename(project), base: "" };
  const config = await load(path);
  if (!isRecord(config)) return { name: basename(project), base: "" };
  const name = typeof config["name"] === "string" && config["name"].length > 0 ? config["name"] : basename(project);
  const identity: AppIdentity = { name, base: baseOf(config) };
  if (typeof config["title"] === "string") identity.title = config["title"];
  return identity;
};

const positive = (value: unknown, fallback: number, label: string): number => {
  if (value === undefined) return fallback;
  if (typeof value !== "number" || !Number.isInteger(value) || value <= 0) throw new Error(`${label} must be a positive integer`);
  return value;
};

const shareTargetOf = (value: unknown, path: string): MobileShareTarget[] => {
  const entries = Array.isArray(value) ? value : [value];
  if (entries.length === 0) throw new Error(`${path} has an empty shareTarget; give it a path`);
  return entries.map((entry, index) => {
    if (!isRecord(entry)) throw new Error(`${path} has shareTarget[${index}] that is not an object; use { path, types? }`);
    const targetPath = entry["path"];
    if (typeof targetPath !== "string" || targetPath.trim() === "" || !targetPath.startsWith("/"))
      throw new Error(`${path} has shareTarget[${index}].path ${JSON.stringify(targetPath)}; it must start with "/"`);
    const types = entry["types"];
    if (types === undefined) return { path: targetPath, types: ["text/plain"] };
    if (!Array.isArray(types) || types.length === 0 || types.some((type) => typeof type !== "string" || type.trim() === "" || /[|;,]/.test(type)))
      throw new Error(`${path} has shareTarget[${index}].types; give a list of MIME types such as ["image/*"]`);
    return { path: targetPath, types: types as string[] };
  });
};

const RESULT_TYPE = /^(image|video)\/(\*|[a-z0-9.+-]+)$/;

const resultPathOf = (value: unknown, key: string, path: string): string | undefined => {
  if (value === undefined) return undefined;
  if (typeof value !== "string" || value.trim() === "" || !value.startsWith("/"))
    throw new Error(`${path} has resultTarget.${key} ${JSON.stringify(value)}; it must start with "/"`);
  return value;
};

const resultTargetOf = (value: unknown, path: string): MobileResultTarget => {
  if (!isRecord(value)) throw new Error(`${path} has resultTarget that is not an object; use { capture?, pick?, types? }`);
  const capture = resultPathOf(value["capture"], "capture", path);
  const pick = resultPathOf(value["pick"], "pick", path);
  if (capture === undefined && pick === undefined) throw new Error(`${path} has a resultTarget with no capture or pick path; give at least one`);
  const target: MobileResultTarget = {};
  if (capture !== undefined) target.capture = capture;
  if (pick !== undefined) target.pick = pick;
  const types = value["types"];
  if (types === undefined) target.types = ["image/*", "video/*"];
  else {
    if (!Array.isArray(types) || types.length === 0 || types.some((type) => typeof type !== "string" || !RESULT_TYPE.test(type)))
      throw new Error(`${path} has resultTarget.types; give image/video MIME types such as ["image/*", "video/*"]`);
    target.types = types as string[];
  }
  return target;
};

const addonsOf = (value: unknown, path: string): MobileAddonsConfig | undefined => {
  if (value === undefined) return undefined;
  if (!isRecord(value)) throw new Error(`${path} has addons that is not an object; use { disable: ["@scope/package"] }`);
  const disable = value["disable"];
  if (disable === undefined) return {};
  if (!Array.isArray(disable) || disable.some((name) => typeof name !== "string" || name.trim() === ""))
    throw new Error(`${path} has addons.disable; give a list of package names such as ["@scope/package"]`);
  return { disable: disable as string[] };
};

const cameraAppOf = (value: unknown, path: string): string | undefined => {
  if (value === undefined) return undefined;
  if (typeof value !== "string" || value.trim() === "" || /\s/.test(value))
    throw new Error(`${path} has cameraApp ${JSON.stringify(value)}; give an Android application id`);
  return value;
};

/** Fill a config's defaults from the app identity and refuse values Android cannot use. */
const RESOURCE_NAME = /^[a-z_][a-z0-9_]*$/;

/** `strings` checked: lower-case resource names, string values, and never `app_name`, which the shell writes. */
const stringsOf = (value: unknown, where: string): Record<string, string> => {
  if (!isRecord(value)) throw new Error(`${where} has strings that is not an object of names to values`);
  const out: Record<string, string> = {};
  for (const [name, text] of Object.entries(value)) {
    if (!RESOURCE_NAME.test(name) || name === "app_name") throw new Error(`${where} has strings.${name}, which is not a resource name (lower-case letters, digits and _) or is app_name`);
    if (typeof text !== "string") throw new Error(`${where} has strings.${name} that is not a string`);
    out[name] = text;
  }
  return out;
};

const RESOURCES_PATH = /^[A-Za-z0-9._-]+(?:\/[A-Za-z0-9._-]+)*$/;

/** A project-relative folder of Android resources, with no absolute path and no `..` segment escaping it. */
const resourcesOf = (value: unknown, where: string): string => {
  if (typeof value !== "string" || value.trim() === "")
    throw new Error(`${where} has resources ${JSON.stringify(value)}; give a project-relative folder such as "mobile/res"`);
  const normalized = value.replaceAll("\\", "/").replace(/\/+$/, "");
  if (!RESOURCES_PATH.test(normalized) || /^[A-Za-z]:/.test(normalized) || normalized.split("/").some((part) => part === ".." || part === "."))
    throw new Error(`${where} has resources ${JSON.stringify(value)}; give a project-relative folder with no ".." and no absolute path`);
  return normalized;
};

const FLAGS = /^[A-Za-z]+(?:\|[A-Za-z]+)*$/;

const permissionOf = (value: unknown, where: string, index: number): MobilePermission => {
  if (typeof value === "string") {
    if (value.trim() === "") throw new Error(`${where} has permissions[${index}] that is empty; give an Android permission name`);
    return { name: value };
  }
  if (!isRecord(value)) throw new Error(`${where} has permissions[${index}] that is not a string or an object; use { name, maxSdkVersion?, usesPermissionFlags? }`);
  const name = value["name"];
  if (typeof name !== "string" || name.trim() === "")
    throw new Error(`${where} has permissions[${index}].name that is not a permission name`);
  const maxSdkVersion = value["maxSdkVersion"];
  if (maxSdkVersion !== undefined && (typeof maxSdkVersion !== "number" || !Number.isInteger(maxSdkVersion) || maxSdkVersion <= 0))
    throw new Error(`${where} has permissions[${index}].maxSdkVersion that is not a positive integer`);
  const usesPermissionFlags = value["usesPermissionFlags"];
  if (usesPermissionFlags !== undefined && (typeof usesPermissionFlags !== "string" || !FLAGS.test(usesPermissionFlags)))
    throw new Error(`${where} has permissions[${index}].usesPermissionFlags that is not a "|"-separated list of flag names`);
  const permission: MobilePermission = { name };
  if (maxSdkVersion !== undefined) permission.maxSdkVersion = maxSdkVersion;
  if (usesPermissionFlags !== undefined) permission.usesPermissionFlags = usesPermissionFlags;
  return permission;
};

const permissionsOf = (value: unknown, where: string): MobilePermission[] => {
  if (!Array.isArray(value) || value.length === 0) throw new Error(`${where} has permissions that is not a non-empty list; give permission names`);
  return value.map((entry, index) => permissionOf(entry, where, index));
};

const INFO_KEY = /^[A-Za-z][A-Za-z0-9_]*$/;

/** The project's `ios.usage` and `ios.info` maps: Info.plist keys with string values. */
const infoMapOf = (value: unknown, where: string, field: string): Record<string, string> => {
  if (value === undefined) return {};
  if (!isRecord(value)) throw new Error(`${where} has ios.${field} that is not an object of Info.plist keys to strings`);
  const out: Record<string, string> = {};
  for (const [key, text] of Object.entries(value)) {
    if (!INFO_KEY.test(key)) throw new Error(`${where} has ios.${field}.${key}, which is not an Info.plist key`);
    if (typeof text !== "string" || text.trim() === "") throw new Error(`${where} has ios.${field}.${key} that is not a non-empty string`);
    out[key] = text;
  }
  return out;
};

const iosOf = (value: unknown, where: string): ResolvedMobileIos => {
  if (value === undefined) return { usage: {}, info: {} };
  if (!isRecord(value)) throw new Error(`${where} has ios that is not an object; use { resources?, usage?, info? }`);
  const resolved: ResolvedMobileIos = { usage: infoMapOf(value["usage"], where, "usage"), info: infoMapOf(value["info"], where, "info") };
  if (value["resources"] !== undefined) resolved.resources = resourcesOf(value["resources"], `${where} ios`);
  return resolved;
};

const deepLinksOf = (value: unknown, where: string): string[] => {
  if (!Array.isArray(value) || value.length === 0) throw new Error(`${where} has deepLinks that is not a non-empty list; give https URLs`);
  return value.map((entry, index) => {
    if (typeof entry !== "string") throw new Error(`${where} has deepLinks[${index}] that is not a URL string`);
    let url: URL;
    try {
      url = new URL(entry);
    } catch {
      throw new Error(`${where} has deepLinks[${index}] ${JSON.stringify(entry)}; give a full URL such as "https://example.com/callback"`);
    }
    if (url.protocol !== "https:") throw new Error(`${where} has deepLinks[${index}] ${JSON.stringify(entry)}; a deep link must use https`);
    if (url.hostname === "" || !/^https:\/\/[^/?#]+/i.test(entry))
      throw new Error(`${where} has deepLinks[${index}] ${JSON.stringify(entry)}; a deep link needs a host`);
    if (url.username !== "" || url.password !== "")
      throw new Error(`${where} has deepLinks[${index}] ${JSON.stringify(entry)}; a deep link cannot carry a user name or password`);
    return entry;
  });
};

export const resolveMobile = (config: MobileConfig, identity: AppIdentity): ResolvedMobile => {
  const name = config.name ?? identity.title ?? identity.name;
  const version = { name: config.version?.name ?? "0.1.0", code: positive(config.version?.code, 1, "version.code") };
  const resolved: ResolvedMobile = {
    appId: config.appId,
    name,
    version,
    orientation: config.orientation ?? "any",
    minSdk: positive(config.minSdk, 26, "minSdk"),
    base: identity.base,
  };
  if (config.shareTarget !== undefined) resolved.shareTarget = shareTargetOf(config.shareTarget, "src/mobile");
  if (config.resultTarget !== undefined) resolved.resultTarget = resultTargetOf(config.resultTarget, "src/mobile");
  const cameraApp = cameraAppOf(config.cameraApp, "src/mobile");
  if (cameraApp !== undefined) resolved.cameraApp = cameraApp;
  if (config.resources !== undefined) resolved.resources = resourcesOf(config.resources, "src/mobile");
  if (config.permissions !== undefined) resolved.permissions = permissionsOf(config.permissions, "src/mobile");
  if (config.deepLinks !== undefined) resolved.deepLinks = deepLinksOf(config.deepLinks, "src/mobile");
  const addons = addonsOf(config.addons, "src/mobile");
  if (addons !== undefined) resolved.addons = addons;
  if (config.strings !== undefined) resolved.strings = stringsOf(config.strings, "src/mobile");
  resolved.ios = iosOf(config.ios, "src/mobile");
  return resolved;
};
