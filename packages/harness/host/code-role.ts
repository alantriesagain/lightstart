// The code column's role as the kit sees it: a class with no-op methods the plugin playing it
// overrides (an app holds one, replaced when that plugin goes). The app's own target extends it
// with what only its code column has (its file, for one).
import { LineSource } from "@lightstart/light/native/tui/lines.ts";
import { Commit } from "@lightstart/workspace/git-log.ts";

/** The code column, as other plugins use it. */
export abstract class CodeRole {
  /** The plugin playing the role ("" for none). */
  owner = "";

  /** Show `path` (folder-relative) with its changes against the compare base. */
  open(_path: string): void {}

  /** Show `path` as `commit` changed it. */
  openCommit(_commit: Commit, _path: string, _mark: string): void {}

  /** The file shown ("" for none). */
  path(): string {
    return "";
  }

  /** Whether it shows a commit's change rather than the work tree. */
  inCommit(): boolean {
    return false;
  }

  /** Show the steps of the subagent called by tool use `id` in its own tab beside Code (focusing it when it is open). */
  openAgent(_id: string): void {}

  /** Show tool call `id` whole in its own tab beside Code: its input and output (a subagent's call: its steps). */
  openCall(_id: string): void {}

  /** Whether the tab shown is not Code. */
  inAgent(): boolean {
    return false;
  }

  /** Close the call or subagent tab shown; false when Code is (true when one closed). */
  closeTab(): boolean {
    return false;
  }

  /** The tab shown: its id (the call id for a subagent or call tab), what it is, and its short title. */
  activeTab(): { id: string; kind: "code" | "agent" | "call"; title: string } {
    return { id: "", kind: "code", title: "Code" };
  }

  /** Show a plugin's own rows (`source`) in place of the file, titled `title`; a press on a row goes to `onPress`. Esc goes back. */
  openView(_source: LineSource, _title: string, _onPress: ((row: number) => void) | null): void {}

  /** The view shown back at its top. */
  toTop(): void {}

  /** Where the view is among the file's changes ("change 2/5 · L40"). */
  position(): string {
    return "";
  }
}

/** The base code role: no code column (a plugin's to install). */
export class NoCodeRole extends CodeRole {}
