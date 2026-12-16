// The start in progress: what the app's parts outside src/controllers read of the controllers that
// hold it. Each controller sets its field when it gets its own `current`, so `current.<x>` is
// always what that controller's `current` is. The kit holds its own fields and a small RunState
// the app's run extends; an app keeps the rest of its start state beside it.
import type { Kernel } from "@lightstart/kernel/kernel.ts";
import type { ScreenController } from "./screen/screen.ts";
import type { FolderController } from "@lightstart/workspace/folder.ts";
import type { Renderer } from "@lightstart/light/native/tui";
import type { Host } from "./host/host.ts";
import type { SessionController } from "./host/session.ts";
import type { KeymapController } from "./host/keymaps.ts";
import type { ApprovalController } from "./host/approval.ts";

/** How long folder events gather before the screen refreshes. */
export const CHANGES_MS = 150;

/** The start's flags and state the kit reads; an app's run subclasses it. */
export class RunState {
  /** The folder the app opens. */
  folder = "";
  /** How long the folder's events gather, in ms. */
  batchMs = CHANGES_MS;
  /** The real app: the log, the signals, the store and the config. A test's run has none of them. */
  real = false;
  /** This lightcode is the assistant: its messages to other sessions are the assistant's. */
  assistant = false;
  /** Where the records store lives ("" for this run's memory only). */
  recordsRoot = "";
  /** Where the hub's state file is read ("" for no hub). */
  hubRoot = "";
  /** The --selftest scenario's name ("" for none). */
  selftest = "";
  /** The --task id this session works on ("" for none). */
  task = "";
  /** Where the built-in plugins are read from ("" for the ones the binary carries). */
  builtinDir = "";
}

export class Current {
  /** This start's screen (src/controllers/screen.ts). */
  screen!: ScreenController;
  /** This start's kernel (src/controllers/kernel.ts). */
  kernel!: Kernel;
  /** This start's session (src/controllers/session.ts). */
  session!: SessionController;
  /** This start's Host (src/controllers/host.ts). */
  host!: Host;
  /** This start's folder (src/controllers/folder.ts). */
  folder!: FolderController;
  /** This start's run (src/controllers/run.ts). */
  run!: RunState;
  /** This start's keymaps (src/controllers/keymap.ts). */
  keymap!: KeymapController;
  /** This start's approval mode (src/controllers/approval.ts). */
  approval!: ApprovalController;
  /** What runs after the first frame (the lightcode controller's `mounted`); set by it. */
  onMounted: ((renderer: Renderer) => void) | null = null;
}

export const current = new Current();
