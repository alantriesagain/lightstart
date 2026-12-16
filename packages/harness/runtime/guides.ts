// The guides and types the app embeds for the agent's `api` and `records` tools: the kit's plugin
// API answers from these, and the app fills them from what its prepare step writes.

/** What the plugin API's guide and types calls answer. */
export class PluginDocs {
  readonly guide: string;
  readonly types: string;
  readonly recordsGuide: string;

  constructor(guide = "", types = "", recordsGuide = "") {
    this.guide = guide;
    this.types = types;
    this.recordsGuide = recordsGuide;
  }
}
