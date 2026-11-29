/**
 * @file @lightstart/mobile: a light app as an Android or iOS app. A project
 * opts in with `src/mobile.ts` or `src/mobile.js` default-exporting
 * `defineMobile`, and the `light mobile:*` commands scaffold, sync and build
 * the shell. The page API lives at `@lightstart/mobile/page`.
 */

export type {
  MobileApi,
  MobileReady,
  MobileShareFile,
  MobileShareOptions,
  MobileShareResult,
  MobileShared,
  MobileSharedFile,
  MobileReminder,
  MobileRemindersApi,
  MobileCaptureOptions,
  MobileCaptureResult,
  MobileResultRequest,
  MobileResultApi,
} from "./page.ts";

/** The orientation the shell holds: `"any"` follows the device. */
export type MobileOrientation = "portrait" | "landscape" | "any";

/** The store version: the name shown and the code Android compares. */
export interface MobileVersion {
  name: string;
  code: number;
}

/** What the shell accepts from another app's share sheet. */
export interface MobileShareTarget {
  path: string;
  types?: string[];
}

/** What another app may start this app for: a capture, a pick, or both. */
export interface MobileResultTarget {
  capture?: string;
  pick?: string;
  types?: string[];
}

/** Which discovered add-ons to leave out of the shell. */
export interface MobileAddonsConfig {
  disable?: string[];
}

/** One `<uses-permission>` the app needs, with Android's optional maximum API and flags. */
export interface MobilePermission {
  name: string;
  maxSdkVersion?: number;
  usesPermissionFlags?: string;
}

/** iOS usage descriptions and extra Info.plist keys the scaffold reads. */
export interface MobileIosConfig {
  /** A project-relative folder copied over `mobile/ios/`, the app's files winning (an asset catalog, an app icon, extra sources). */
  resources?: string;
  /** Usage descriptions iOS shows before protected access, keyed by Info.plist key such as `NSCameraUsageDescription`. */
  usage?: Record<string, string>;
  /** Extra Info.plist string keys, such as an add-on's configuration. */
  info?: Record<string, string>;
}

/** The iOS side of a config, validated and filled. */
export interface ResolvedMobileIos {
  resources?: string;
  usage: Record<string, string>;
  info: Record<string, string>;
}

/** What `src/mobile.ts` (or `.js`) declares. */
export interface MobileConfig {
  appId: string;
  name?: string;
  version?: Partial<MobileVersion>;
  orientation?: MobileOrientation;
  minSdk?: number;
  shareTarget?: MobileShareTarget | MobileShareTarget[];
  resultTarget?: MobileResultTarget;
  cameraApp?: string;
  /** A project-relative folder of Android resources copied over the shell's `app/src/main/res/`, the app's files winning. */
  resources?: string;
  /** Permissions the page needs, merged with the template's and the add-ons' without duplicates. */
  permissions?: (string | MobilePermission)[];
  /** `https://host/path` prefixes that open the app, delivered to the page as a `link` event. */
  deepLinks?: string[];
  /** String resources written beside `app_name` in `res/values/strings.xml`, for add-ons that read them (a location add-on's API key). Names are lower-case resource names. */
  strings?: Record<string, string>;
  /** The iOS shell's own resources, usage descriptions and Info.plist keys. */
  ios?: MobileIosConfig;
  addons?: MobileAddonsConfig;
}

/** The defaults the commands fill in for a config. */
export interface ResolvedMobile {
  appId: string;
  name: string;
  version: MobileVersion;
  orientation: MobileOrientation;
  minSdk: number;
  shareTarget?: MobileShareTarget[];
  resultTarget?: MobileResultTarget;
  cameraApp?: string;
  resources?: string;
  permissions?: MobilePermission[];
  deepLinks?: string[];
  addons?: MobileAddonsConfig;
  strings?: Record<string, string>;
  ios?: ResolvedMobileIos;
  base: string;
}

const ORIENTATIONS: readonly MobileOrientation[] = ["portrait", "landscape", "any"];

/** Whether a value is one of the orientations the shell understands. */
export const isOrientation = (value: unknown): value is MobileOrientation => typeof value === "string" && (ORIENTATIONS as readonly string[]).includes(value);

/** Keep the config's literal type and refuse one without an app id. */
export const defineMobile = (config: MobileConfig): MobileConfig => {
  if (typeof config.appId !== "string" || config.appId.trim() === "") throw new Error("defineMobile needs an appId, such as \"com.example.app\"");
  return config;
};
