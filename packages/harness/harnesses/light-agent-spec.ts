// Light agent's settings for a harness: the base prompt it starts with, the built-in tools it offers
// and the context files it reads into its prompt. Empty values keep light agent's own.

/** What a harness sets on light agent. */
export class LightAgentSpec {
  /** Light agent's base prompt ("" keeps its own). */
  prompt: string;
  /** The built-in tools it offers by name (empty keeps all). */
  tools: string[];
  /** The context file names it reads into its prompt (empty keeps its own list). */
  context: string[];

  constructor(prompt = "", tools: string[] = [], context: string[] = []) {
    this.prompt = prompt;
    this.tools = tools;
    this.context = context;
  }
}
