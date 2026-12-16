// A project's identity for the records (ASSISTANT.md, Records): the repository's oldest root commit,
// as src/peers names a repository, so worktrees and clones share one id, else a short hash of the
// folder's real path. `projectOf` reads git with `spawnSync` and `-C`, which is the one working
// directory a native build's spawnSync takes.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { basename } from "node:path";
import { realPath } from "@lightstart/lib/fs.ts";

/** What git answers, and whether it succeeded. */
class GitRun {
  readonly ok: boolean;
  readonly text: string;

  constructor(ok: boolean, text: string) {
    this.ok = ok;
    this.text = text;
  }
}

const git = (args: string[]): GitRun => {
  const run = spawnSync("git", args);
  const text = run.stdout === null || run.stdout === undefined ? "" : run.stdout.toString("utf8");
  return new GitRun(run.status === 0, text);
};

/** The repository's oldest root commit, or "" when `dir` is not a repository with a commit. */
const rootCommitOf = (dir: string): string => {
  let run = git(["-C", dir, "rev-list", "--max-parents=0", "HEAD"]);
  // A bare repository made empty still has its default branch's HEAD unborn after a push of another
  // name: its refs hold the commits.
  if (!run.ok) run = git(["-C", dir, "rev-list", "--max-parents=0", "--all"]);
  if (!run.ok) return "";
  const lines = run.text.split("\n").filter((l: string) => l.trim().length > 0);
  return lines.length > 0 ? lines[lines.length - 1].trim() : "";
};

/** The checkout's root as git names it, "" when git does not. */
const toplevelOf = (dir: string): string => {
  const run = git(["-C", dir, "rev-parse", "--show-toplevel"]);
  return run.ok ? run.text.trim() : "";
};

/** A short stable hash of a path, for a folder no repository names. */
const hashOf = (text: string): string => createHash("sha256").update(text).digest("hex").slice(0, 12);

/** A project as projects/<id>/project.json keeps it (toJson builds the literal written). */
export class ProjectRecord {
  id = "";
  name = "";
  /** The repository's oldest root commit ("" for a folder no repository names). */
  rootCommit = "";
  /** Every real path the project was seen at, in the order they were added. */
  folders: string[] = [];
  createdMs = 0;

  toJson(): unknown {
    const folders: unknown[] = [];
    for (const f of this.folders) folders.push(f);
    return {
      id: this.id,
      name: this.name,
      rootCommit: this.rootCommit,
      folders,
      createdMs: this.createdMs,
    };
  }
}

/**
 * The project `folder` belongs to: its real path, the repository's oldest root commit as the id
 * (`git-<sha>`, shared by worktrees and clones) or a hash of the real path (`path-<hash>`), the
 * checkout's basename as the name, and the real path as its one folder. `byPath` names it by its
 * path alone, the folder a project of its own though it sits in a repository (a harness whose
 * folder is its own work, as the jobs harness's is).
 */
export const projectOf = (folder: string, byPath: boolean = false): ProjectRecord => {
  const real = realPath(folder);
  const top = byPath ? "" : toplevelOf(real);
  const commit = top.length > 0 ? rootCommitOf(real) : "";
  const p = new ProjectRecord();
  p.rootCommit = commit;
  p.id = commit.length > 0 ? "git-" + commit : "path-" + hashOf(real);
  p.name = basename(top.length > 0 ? top : real);
  p.folders.push(real);
  p.createdMs = Date.now();
  return p;
};
