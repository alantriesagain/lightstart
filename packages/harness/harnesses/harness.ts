// A harness: a kind of work lightcode is opened for (coding, the assistant, jobs), as
// PLAN-harness-kit.md describes. One is chosen when the app starts (controllers/run.ts) and the parts
// that differ between kinds of work read it: the built-in plugins that load, the words the screen
// shows, and the first sentence of the paragraph every agent's prompt starts with.

import { LayoutColumn, codingLayout } from "./layout.ts";
import { LightAgentSpec } from "./light-agent-spec.ts";

/** One harness's definition. */
export class Harness {
  /** What `--harness` and config.json's "harness" name it by. */
  readonly name: string;
  /** The app's word after the session's title in the terminal's title. */
  readonly title: string;
  /** The brand at the menu bar's left end. */
  readonly brand: string;
  /** The first sentence of the fixed paragraph before the user's and the folder's prompt.md. */
  readonly role: string;
  /** The built-in plugins it loads, by id; the user's and the folder's own plugins always load. */
  readonly plugins: string[];
  /** Light agent's prompt, tools and context files in this harness. */
  lightAgent = new LightAgentSpec();
  /** Its columns, left to right (src/harnesses/layout.ts). */
  layout: LayoutColumn[] = codingLayout();
  /** Its folder is a project of its own, named by its path, though it sits in a repository. */
  projectByPath = false;
  /** Its columns' widths, in config.json's "columns" shape (`{ "chat": "30%" }`); the user's and the project's go over them. Null for none. */
  columns: unknown = null;

  constructor(name: string, title: string, brand: string, role: string, plugins: string[]) {
    this.name = name;
    this.title = title;
    this.brand = brand;
    this.role = role;
    this.plugins = plugins;
  }

  /** Whether the built-in plugin `id` loads in this harness. */
  loads(id: string): boolean {
    return this.plugins.includes(id);
  }
}
