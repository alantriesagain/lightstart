// Where a journal's commit events come from: a source of the repository state in a folder, and
// the no-op default that answers no commits. The app gives the journal its own source when it
// wants commits recorded.

/** One commit a source listed: its sha and subject, the lines it added and removed, and how many files it changed. */
export class CommitInfo {
  sha = "";
  subject = "";
  added = 0;
  removed = 0;
  files = 0;
}

/** What a journal asks about the repository in a folder. */
export abstract class CommitSource {
  /** HEAD's commit in `folder`, "" when it is not a repository or has none. */
  abstract head(folder: string): string;

  /** The commits between `old` and `now` (the newest 50), newest first. */
  abstract commitsSince(folder: string, old: string, now: string): CommitInfo[];
}

/** A source that answers no commits: HEAD is always "" and nothing changed between two looks. */
export class NoCommitSource extends CommitSource {
  head(_folder: string): string {
    return "";
  }

  commitsSince(_folder: string, _old: string, _now: string): CommitInfo[] {
    return [];
  }
}
