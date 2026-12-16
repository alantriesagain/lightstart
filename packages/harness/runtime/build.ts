// The build a running binary is and the stamp a built-in plugin folder carries: the kit checks
// whether the two agree without knowing the app's stamp's name or where its build id comes from.
// The app subclasses this over its generated build info and stamp reader, and sets it as the
// running build for the kit's pieces (the hub, a worker's description) to read.
import { identity } from "../identity.ts";

/** What the runtime needs of the app's build: its version and the build a plugin file's folder was written for. */
export abstract class BuildInfo {
  /** This binary's version. */
  abstract version(): string;

  /** This binary's build id (for lightcode, its version and build time); the version when the app has none. */
  id(): string {
    return this.version();
  }

  /** The one-line build the app prints (its name and build id). */
  line(): string {
    return identity.name + " " + this.id();
  }

  /** The build `file`'s folder was written for ("" when it has no stamp). */
  abstract stamped(file: string): string;

  /** Whether `file` is a built-in plugin from a build other than this binary's. */
  fromOther(file: string): boolean {
    const build = this.stamped(file);
    return build.length > 0 && build !== this.version();
  }
}

/** A build with no version and no stamps: every file is this build's. */
export class NoBuildInfo extends BuildInfo {
  version(): string {
    return "";
  }

  stamped(_file: string): string {
    return "";
  }
}

/** The app's running build, set when its build module loads; the kit's pieces read it. */
export class RunningBuild {
  current: BuildInfo = new NoBuildInfo();
}

export const runningBuild = new RunningBuild();

