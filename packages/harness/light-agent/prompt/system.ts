// The system prompt's blocks. The stable ones first, cached by a provider that caches: the base
// text (who the agent is, how it works with its tools), the folder and platform, the project's
// text the ACP client passes (lightcode's fixed paragraph and the project's prompt.md), the
// project's instructions (AGENTS.md and the like, a trusted folder's) and the skills offered.
// Then one small block that changes: the date and the mode's note, which the loop sends last and
// uncached.
import { join } from "node:path";
import { contextFiles, contextSection } from "./context-files.ts";
import { scanSkills, skillsSection } from "./skills.ts";

const BASE =
  "You are the light agent, lightcode's coding agent, in the user's project folder from a terminal. " +
  "Read before you change, keep changes small, and explain what you did in a few plain sentences. " +
  "Answer in terse markdown. Never claim to have done what you did not do.\n\n" +
  "Read before you Write over an existing file. Independent read-only calls in one reply run together. " +
  "When a decision is the user's, ask with mcp__lightcode__AskUser when you have it instead of guessing.";

/** What the stable blocks are made of. */
export class SystemFacts {
  cwd = "";
  platform = "";
  /** The base prompt the harness set ("" keeps light agent's own). */
  basePrompt = "";
  /** The context file names the harness set (empty keeps light agent's own). */
  contextNames: string[] = [];
  /** The project's text from the client ("" for none). */
  projectText = "";
  /** Whether the project's folder is the worker's (empty): its instructions come in `context`, not from files. */
  remote = false;
  /** The project's instructions the client sends in remote mode, where the context files would go ("" for none). */
  context = "";
  trusted = false;
  /** The user's home ("" for none: no user skills) and the light agent's folder under the store. */
  home = "";
  lightAgentRoot = "";
}

/** The stable blocks for a session. */
export const systemBlocks = (f: SystemFacts): string[] => {
  const base = f.basePrompt.length > 0 ? f.basePrompt : BASE;
  const out: string[] = [base + "\n\nThe folder: " + f.cwd + "\nThe platform: " + f.platform];
  if (f.projectText.trim().length > 0) out.push(f.projectText.trim());
  let context = "";
  let skills = "";
  if (f.remote) {
    // The worker's folder holds nothing of the project: its instructions arrive from the client, and
    // its skills and context files are not read there. The user's own light agent instructions stay.
    const given = f.context.trim();
    const userFile = f.lightAgentRoot.length > 0 ? join(f.lightAgentRoot, "AGENTS.md") : "";
    const fromUser = contextSection(contextFiles("", false, userFile, f.contextNames));
    if (given.length > 0) context = "The project's instructions, which you follow:\n\n" + given + (fromUser.length > 0 ? "\n\n" + fromUser : "");
    else context = fromUser;
    skills = skillsSection(scanSkills("", false, f.home, f.lightAgentRoot));
  } else {
    context = contextSection(contextFiles(f.cwd, f.trusted, f.lightAgentRoot.length > 0 ? join(f.lightAgentRoot, "AGENTS.md") : "", f.contextNames));
    skills = skillsSection(scanSkills(f.cwd, f.trusted, f.home, f.lightAgentRoot));
  }
  const tail = [context, skills].filter((s) => s.length > 0).join("\n\n");
  if (tail.length > 0) out.push(tail);
  return out;
};

/** The block that changes: today's date, and in plan mode what the mode allows (`planTool` the tool that presents the plan, "" for none). */
export const turnNote = (date: string, mode: string, planTool: string): string => {
  const today = "Today is " + date + ".";
  if (mode !== "plan") return today;
  return today + " Plan mode: only the read-only tools are offered. Explore and think, change nothing" + (planTool.length > 0 ? ", and when the plan is ready present it with " + planTool + " and wait for the answer." : ", and give the plan as your answer.");
};
