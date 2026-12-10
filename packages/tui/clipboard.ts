/**
 * @file The system clipboard, as a terminal program reaches it. OSC 52 asks the terminal to set it
 * (kitty, WezTerm, Alacritty, foot, iTerm2, Windows Terminal; over SSH too); a clipboard tool
 * (xclip, xsel, wl-copy) sets it where the terminal does not take OSC 52, as VTE's terminals do
 * not (Guake, GNOME Terminal, Tilix: they set VTE_VERSION). config.json's "clipboard" says how:
 * "auto" (OSC 52, or the tool under VTE), "osc52", or "xclip" (a tool, whichever is installed).
 * Until the entry configures it the clipboard does nothing, so tests never reach the real one.
 *
 * In auto mode a copy goes by OSC 52 where the terminal takes it, and by the tool under VTE (OSC 52
 * when there is no tool). Reading goes by a tool that can (wl-paste under Wayland, xclip under
 * X11): an image is listed by its type, then read into a file through a shell redirect so its
 * bytes never pass through a string, and the text is read into a string.
 */
import { spawn, spawnSync } from "node:child_process";
import { errorMessage } from "@lightstart/lib/json.ts";
import { existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";

/** Whether `name` is on `path`. */
const onPath = (path: string, name: string): boolean => {
  for (const dir of path.split(":")) if (dir.length > 0 && existsSync(join(dir, name))) return true;
  return false;
};

/** A clipboard tool: its command and arguments, reading the text on stdin. */
export class ClipboardTool {
  readonly command: string;
  readonly args: string[];

  constructor(command: string, args: string[]) {
    this.command = command;
    this.args = args;
  }
}

/**
 * A clipboard reader: the tool that lists the clipboard's types and reads one of them (wl-paste
 * under Wayland, xclip under X11). It reads text into its output, and an image through a shell
 * redirect into a file.
 */
export class ClipboardReader {
  readonly command: string;
  readonly wayland: boolean;

  constructor(command: string, wayland: boolean) {
    this.command = command;
    this.wayland = wayland;
  }

  /** The command and arguments that list the types on the clipboard, one per line. */
  listArgs(): string[] {
    return this.wayland ? ["--list-types"] : ["-selection", "clipboard", "-t", "TARGETS", "-o"];
  }

  /** The shell line that reads `type` from the clipboard into `file` (the bytes through the redirect, never through the program). */
  imageShell(type: string, file: string): string {
    return this.wayland
      ? this.command + " --no-newline --type " + type + " > " + shellQuote(file)
      : this.command + " -selection clipboard -t " + type + " -o > " + shellQuote(file);
  }

  /** The command and arguments that read the clipboard's text. */
  textArgs(): string[] {
    return this.wayland ? ["--no-newline", "--type", "text"] : ["-selection", "clipboard", "-o"];
  }
}

/** A path as one sh word: single-quoted, a single quote escaped. */
export const shellQuote = (text: string): string => "'" + text.split("'").join("'\\''") + "'";

/** The OSC 52 sequence that sets the clipboard to `text`. */
export const osc52 = (text: string): string => "\x1b]52;c;" + Buffer.from(text, "utf8").toString("base64") + "\x07";

/** The first clipboard tool on `path` for the display there is (X11: xclip, xsel; Wayland: wl-copy); null for none. */
export const findTool = (path: string, x11: boolean, wayland: boolean): ClipboardTool | null => {
  if (wayland && onPath(path, "wl-copy")) return new ClipboardTool("wl-copy", []);
  if (x11 && onPath(path, "xclip")) return new ClipboardTool("xclip", ["-selection", "clipboard"]);
  if (x11 && onPath(path, "xsel")) return new ClipboardTool("xsel", ["--clipboard", "--input"]);
  return null;
};

/**
 * The clipboard reader on `path` for the display there is: wl-paste under Wayland (preferred,
 * since XWayland sessions set DISPLAY too), xclip under X11; null for none. xsel cannot read
 * images, so it is not a reader.
 */
export const findReader = (path: string, x11: boolean, wayland: boolean): ClipboardReader | null => {
  if (wayland && onPath(path, "wl-paste")) return new ClipboardReader("wl-paste", true);
  if (x11 && onPath(path, "xclip")) return new ClipboardReader("xclip", false);
  return null;
};

/** The image types reading prefers, and the file extension each is written with. */
const IMAGE_EXTENSIONS = new Map<string, string>([
  ["image/png", "png"],
  ["image/jpeg", "jpg"],
  ["image/webp", "webp"],
  ["image/gif", "gif"],
]);
const IMAGE_ORDER = ["image/png", "image/jpeg", "image/webp", "image/gif"];

/** The image type in `types` reading prefers (png, then jpeg, webp, gif); "" for none. */
export const imageTypeIn = (types: string[]): string => {
  for (const type of IMAGE_ORDER) if (types.includes(type)) return type;
  return "";
};

/** The file extension an image type is written with; "" for a type reading does not take. */
export const imageExtension = (type: string): string => IMAGE_EXTENSIONS.get(type) ?? "";

/** How a copy goes for `mode` ("auto", "osc52", "xclip"): "osc52", "tool", or "" when it cannot. */
export const wayFor = (mode: string, vte: boolean, tool: boolean): string => {
  if (mode === "osc52") return "osc52";
  if (mode === "xclip") return tool ? "tool" : "";
  return vte && tool ? "tool" : "osc52";
};

/** How long a clipboard tool gets before a read is abandoned. */
const READ_TIMEOUT = 2000;

export class Clipboard {
  /** "auto", "osc52", "xclip", or "off" (the default until the entry configures it). */
  mode = "off";
  /** Writes OSC 52 to the terminal (the entry sets it). */
  onWrite: ((text: string) => void) | null = null;
  /** Why the last read failed ("" for none or when it went). */
  lastError = "";
  private tool: ClipboardTool | null = null;
  private reader: ClipboardReader | null = null;
  private vte = false;

  /** Copy as config.json's `mode` says, in the environment the process runs in. */
  configure(mode: string): void {
    this.mode = mode === "osc52" || mode === "xclip" ? mode : "auto";
    const env = process.env;
    this.vte = (env.VTE_VERSION ?? "").length > 0;
    const x11 = (env.DISPLAY ?? "").length > 0;
    const wayland = (env.WAYLAND_DISPLAY ?? "").length > 0;
    this.tool = findTool(env.PATH ?? "", x11, wayland);
    this.reader = findReader(env.PATH ?? "", x11, wayland);
  }

  /** Put `text` on the clipboard; "" when it went, else why not. */
  copy(text: string): string {
    if (this.mode === "off") return "";
    const way = wayFor(this.mode, this.vte, this.tool !== null);
    const tool = this.tool;
    if (way === "tool" && tool !== null) return this.run(tool, text);
    const fn = this.onWrite;
    if (way === "osc52" && fn !== null) {
      fn(osc52(text));
      return "";
    }
    return this.mode === "xclip" ? "no clipboard tool found (install xclip, xsel or wl-copy)" : "nowhere to copy to";
  }

  /**
   * Read the clipboard's image into a new file in `dir` (made when missing), answering its path;
   * "" when there is no image, no reader, or it failed (`lastError` says why).
   */
  readImage(dir: string): string {
    this.lastError = "";
    if (this.mode === "off") return "";
    const reader = this.reader;
    if (reader === null) return "";
    const type = imageTypeIn(this.listTypes(reader));
    if (type.length === 0) return "";
    const file = join(dir, "paste-" + String(Date.now()) + "." + imageExtension(type));
    try {
      mkdirSync(dir, { recursive: true });
    } catch (err) {
      this.lastError = "cannot make " + dir + ": " + errorMessage(err, "error");
      return "";
    }
    const run = spawnSync("sh", ["-c", reader.imageShell(type, file)], { timeout: READ_TIMEOUT, stdio: "ignore" });
    if (run.status !== 0 || !existsSync(file)) {
      this.lastError = "cannot read the clipboard image";
      return "";
    }
    return file;
  }

  /** Read the clipboard's text; "" when there is none, no reader, or it failed (`lastError` says why). */
  readText(): string {
    this.lastError = "";
    if (this.mode === "off") return "";
    const reader = this.reader;
    if (reader === null) return "";
    const run = spawnSync(reader.command, reader.textArgs(), { timeout: READ_TIMEOUT, encoding: "utf8" });
    if (run.status !== 0 || typeof run.stdout !== "string") {
      this.lastError = "cannot read the clipboard text";
      return "";
    }
    return run.stdout;
  }

  /** The types `reader` lists for the clipboard; none when it fails. */
  private listTypes(reader: ClipboardReader): string[] {
    const run = spawnSync(reader.command, reader.listArgs(), { timeout: READ_TIMEOUT, encoding: "utf8" });
    if (run.status !== 0 || typeof run.stdout !== "string") return [];
    const out: string[] = [];
    for (const line of run.stdout.split("\n")) {
      const type = line.trim();
      if (type.length > 0) out.push(type);
    }
    return out;
  }

  /** Feed `text` to the tool. Its output is not piped: xclip forks a server that would hold the pipes open. */
  private run(tool: ClipboardTool, text: string): string {
    try {
      const child = spawn(tool.command, tool.args, { stdio: ["pipe", "ignore", "ignore"] });
      child.on("error", (_e: Error) => {});
      child.stdin!.on("error", (_e: Error) => {});
      child.stdin!.write(text);
      child.stdin!.end();
      return "";
    } catch (err) {
      return tool.command + ": " + (errorMessage(err, "cannot start"));
    }
  }
}
