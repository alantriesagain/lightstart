/**
 * @file What an iOS build needs and where its products land. Generation and
 * this check are pure; the Xcode toolchain only exists on macOS.
 */

import { spawnSync } from "node:child_process";

/** Whether a command is on the PATH. */
export const commandOnPath = (command: string): boolean =>
  spawnSync(process.platform === "win32" ? "where" : "which", [command], { stdio: "ignore" }).status === 0;

/**
 * The first thing an iOS build lacks, or null when this machine can build one:
 * macOS, then Xcode's `xcodebuild`, then `xcodegen`.
 */
export const iosToolingProblem = (platform: NodeJS.Platform, onPath: (command: string) => boolean = commandOnPath): string | null => {
  if (platform !== "darwin") return `iOS builds need macOS with Xcode (xcodegen and xcodebuild); this machine is ${platform}`;
  if (!onPath("xcodegen")) return "iOS builds need xcodegen on the PATH (brew install xcodegen)";
  if (!onPath("xcodebuild")) return "iOS builds need Xcode's xcodebuild on the PATH";
  return null;
};

/** The newest iOS simulator runtime first, for picking where `mobile:run` installs. */
export interface Simulator {
  udid: string;
  name: string;
  state: string;
  runtime: string;
}

type SimctlDevices = { devices?: Record<string, Array<{ udid: string; name: string; state: string; isAvailable?: boolean }>> };

const iosVersion = (runtime: string): number[] =>
  (runtime.split(".SimRuntime.iOS-")[1] || "0").split("-").map((part) => Number(part) || 0);

const newerFirst = (a: Simulator, b: Simulator): number => {
  const [x, y] = [iosVersion(a.runtime), iosVersion(b.runtime)];
  for (let index = 0; index < Math.max(x.length, y.length); index += 1) {
    if ((x[index] || 0) !== (y[index] || 0)) return (y[index] || 0) - (x[index] || 0);
  }
  return 0;
};

/** Every available iOS simulator in `xcrun simctl list devices available -j` output, newest runtime first. */
export const simulatorsOf = (json: string): Simulator[] => {
  const parsed = JSON.parse(json) as SimctlDevices;
  return Object.entries(parsed.devices ?? {})
    .filter(([runtime]) => runtime.includes(".SimRuntime.iOS-"))
    .flatMap(([runtime, list]) =>
      list
        .filter((device) => device.isAvailable !== false)
        .map((device) => ({ udid: device.udid, name: device.name, state: device.state, runtime })),
    )
    .sort(newerFirst);
};

/** The simulator to run on: the named one, else a booted iPhone, else the newest iPhone. */
export const pickSimulator = (simulators: Simulator[], wanted?: string): Simulator | null => {
  if (wanted !== undefined && wanted !== "") return simulators.find((sim) => sim.udid === wanted || sim.name === wanted) ?? null;
  const phones = simulators.filter((sim) => sim.name.startsWith("iPhone"));
  return phones.find((sim) => sim.state === "Booted") ?? phones[0] ?? null;
};
