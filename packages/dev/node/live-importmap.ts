/**
 * @file The running server's importmap kept as the project is now: rebuilt when `package.json`,
 * the page or what is installed in `node_modules` changes, with an extension's entries kept.
 */
import { watch, type FSWatcher } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { importmapFromHtml, mergeImportMaps, type ImportMap, type ImportMapLog } from "../importmap.ts";
import { buildImportMap } from "./importmap.ts";
import type { Watcher } from "./watch.ts";

/** What the map is read from, and the files each package manager writes last when it installs. */
const SOURCES = ["package.json", "index.html", "node_modules", "node_modules/.modules.yaml", "node_modules/.package-lock.json", "node_modules/.yarn-state.yml"];

const SETTLE_MS = 200;

const stampOf = async (projectDir: string): Promise<string> => {
  const times = await Promise.all(SOURCES.map((source) => stat(join(projectDir, source)).then((found) => found.mtimeMs, () => 0)));
  return times.join(" ");
};

const read = async (projectDir: string, log?: ImportMapLog): Promise<ImportMap> => {
  const built = buildImportMap(projectDir, log);
  const html = await readFile(join(projectDir, "index.html"), "utf8").catch(() => "");
  return mergeImportMaps(built, importmapFromHtml(html));
};

/** Make `map` say what `now` does where it still says what `before` did, leaving what others set. */
export const updateImportMap = (map: ImportMap, before: ImportMap, now: ImportMap): boolean => {
  let changed = false;
  for (const specifier of new Set([...Object.keys(before), ...Object.keys(now)])) {
    if (map[specifier] !== before[specifier] || before[specifier] === now[specifier]) continue;
    const target = now[specifier];
    if (target === undefined) delete map[specifier];
    else map[specifier] = target;
    changed = true;
  }
  return changed;
};

/** A project's importmap, one object for as long as the server runs. */
export class LiveImportMap {
  readonly map: ImportMap;
  private readonly projectDir: string;
  private readonly log: ImportMapLog | undefined;
  private built: ImportMap;
  private stamp: string;
  private edition = 0;
  private refreshing: Promise<void> | null = null;

  private constructor(projectDir: string, built: ImportMap, stamp: string, log?: ImportMapLog) {
    this.projectDir = projectDir;
    this.map = { ...built };
    this.built = built;
    this.stamp = stamp;
    this.log = log;
  }

  /** Read the project's importmap; a warning is logged once however often the map is rebuilt. */
  static async open(projectDir: string, log?: ImportMapLog): Promise<LiveImportMap> {
    const said = new Set<string>();
    const once: ImportMapLog | undefined = log === undefined ? undefined : {
      warn: (message: string) => {
        if (said.has(message)) return;
        said.add(message);
        log.warn(message);
      },
    };
    const stamp = await stampOf(projectDir);
    return new LiveImportMap(projectDir, await read(projectDir, once), stamp, once);
  }

  /** Bring the map up to date when the project's packages moved since it was read. */
  refresh(): Promise<void> {
    this.refreshing ??= this.update().finally(() => {
      this.refreshing = null;
    });
    return this.refreshing;
  }

  /** Call `changed` when an install changed the map, once `node_modules` is quiet; a project with no `node_modules` yet is brought up to date by its next page. */
  watch(changed: () => void): Watcher {
    let timer: NodeJS.Timeout | undefined;
    let told = this.edition;
    const settled = async (): Promise<void> => {
      await this.refresh();
      if (this.edition === told) return;
      told = this.edition;
      changed();
    };
    const schedule = (): void => {
      clearTimeout(timer);
      timer = setTimeout(() => void settled().catch(() => undefined), SETTLE_MS);
    };
    let installs: FSWatcher | null = null;
    try {
      installs = watch(join(this.projectDir, "node_modules"), schedule);
      installs.on("error", () => undefined);
    } catch {}
    return {
      close: () => {
        clearTimeout(timer);
        installs?.close();
      },
    };
  }

  private async update(): Promise<void> {
    const stamp = await stampOf(this.projectDir);
    if (stamp === this.stamp) return;
    const now = await read(this.projectDir, this.log);
    if (updateImportMap(this.map, this.built, now)) this.edition++;
    this.built = now;
    this.stamp = stamp;
  }
}
