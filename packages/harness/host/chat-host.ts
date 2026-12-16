// lightcode's host as the chat's views see it (src/chat's ChatHost): each answer the host's own of
// the moment, over the controllers that hold it.
import { ChatHost } from "../chat/host.ts";
import { ChatTarget, ToolsTarget } from "../chat/roles.ts";
import { Conversation } from "../conversation/conversation.ts";
import { PromptHistory } from "../conversation/history.ts";
import { Kernel } from "@lightstart/kernel/kernel.ts";
import { ScreenController } from "../screen/screen.ts";
import { FolderController } from "@lightstart/workspace/folder.ts";
import { spawn } from "node:child_process";
import { readdirSync, statSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import { Roles } from "./roles.ts";
import { SessionController } from "./session.ts";

export class HostChat extends ChatHost {
  readonly session: SessionController;
  readonly screenController: ScreenController;
  readonly kernelController: Kernel;
  readonly roles: Roles;
  readonly folder: FolderController;
  /** The watched session's conversation the chat shows instead of this app's (null for its own). */
  viewerConversation: Conversation | null = null;

  constructor(session: SessionController, screen: ScreenController, kernel: Kernel, roles: Roles, folder: FolderController) {
    super();
    this.session = session;
    this.screenController = screen;
    this.kernelController = kernel;
    this.roles = roles;
    this.folder = folder;
  }

  override current(): Conversation {
    const viewed = this.viewerConversation;
    return viewed !== null ? viewed : this.session.conversation;
  }

  override viewer(): Conversation | null {
    return this.viewerConversation;
  }

  override screen(): ScreenController {
    return this.screenController;
  }

  override kernel(): Kernel {
    return this.kernelController;
  }

  override chat(): ChatTarget {
    return this.roles.chat;
  }

  override tools(): ToolsTarget {
    return this.roles.tools;
  }

  override openCall(id: string): void {
    this.roles.code.openCall(id);
  }

  override paths(): string[] {
    return this.folder.paths();
  }

  override history(): PromptHistory {
    return this.session.history;
  }

  override pasteImage(): string {
    const store = this.session.store;
    if (store === null) return "";
    const dir = join(store.root, "pastes");
    const clipboard = this.screenController.clipboard;
    const path = clipboard.readImage(dir);
    if (clipboard.lastError.length > 0) this.screenController.tell("cannot paste image: " + clipboard.lastError);
    if (path.length > 0) this.prunePastes(dir);
    return path;
  }

  override pasteText(): string {
    return this.screenController.clipboard.readText();
  }

  /** Remove pastes in `dir` older than 30 days. */
  private prunePastes(dir: string): void {
    const cutoff = Date.now() - 30 * 24 * 60 * 60 * 1000;
    let names: string[] = [];
    try {
      names = readdirSync(dir);
    } catch {
      return;
    }
    for (const name of names) {
      const path = join(dir, name);
      try {
        const st = statSync(path);
        if (st.isFile() && st.mtimeMs < cutoff) unlinkSync(path);
      } catch {
        continue;
      }
    }
  }

  override openPath(path: string): void {
    const command = process.platform === "darwin" ? "open" : process.platform === "win32" ? "cmd" : "xdg-open";
    const args = process.platform === "win32" ? ["/c", "start", "", path] : [path];
    try {
      const child = spawn(command, args, { stdio: "ignore", detached: true });
      child.on("error", () => {});
      child.unref();
    } catch {
      // The image does not open: nothing to say about it.
    }
  }
}
