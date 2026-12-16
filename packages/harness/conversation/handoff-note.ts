// The note an agent gets after /handoff (REMOTE.md, Resume and handoff): the session's summary and
// its recent turns, so Claude Code, opencode or another agent can continue. Pure: transcript text
// and summary in, the note text out. The turns are walked newest to oldest and kept until the
// budget (characters or turns), always at a turn boundary, then put oldest first.
import { Item, PROMPT, RUN, TEXT, TOOL, Turn } from "./model.ts";
import { replayTranscript } from "./transcript.ts";

/** How much of the session's recent turns the note carries. */
export const NOTE_BUDGET = 12000;
export const NOTE_TURNS = 8;

/** The text of the assistant's messages in a turn, oldest first. */
const replyOf = (turn: Turn): string => {
  const parts: string[] = [];
  for (const item of turn.body.children)
    if (item.kind === TEXT) {
      const text = item.text.trim();
      if (text.length > 0) parts.push(text);
    }
  return parts.join("\n\n");
};

/** One line for a call: its name and what it did (a command after a colon, otherwise beside the name). */
const toolLine = (item: Item): string => {
  const name = item.tool.length > 0 ? item.tool : item.name;
  const summary = item.summary.trim();
  if (summary.length === 0) return name;
  return item.category === RUN ? name + ": " + summary : name + " " + summary;
};

/** The calls made directly in a turn, one line each. */
const toolsOf = (turn: Turn): string[] => {
  const out: string[] = [];
  for (const item of turn.body.children) if (item.kind === TOOL) out.push(toolLine(item));
  return out;
};

/** The prompt a turn opened with, "" when it has none (an app notice's turn). */
const promptOf = (turn: Turn): string => {
  const prompt = turn.prompt;
  return prompt !== null && prompt.kind === PROMPT ? prompt.text.trim() : "";
};

/** The turn as text: its prompt, the assistant's reply and its calls; "" for a turn with no prompt. */
const turnText = (turn: Turn): string => {
  const prompt = promptOf(turn);
  if (prompt.length === 0) return "";
  const reply = replyOf(turn);
  const tools = toolsOf(turn);
  const lines: string[] = ["User: " + prompt];
  lines.push("Assistant: " + (reply.length > 0 ? reply : "(no reply)"));
  if (tools.length > 0) lines.push("Calls: " + tools.join("; "));
  return lines.join("\n");
};

/**
 * The handoff note: who handed the session over, the folder, the summary when there is one, the
 * recent turns within the budget and how many earlier ones were left out, and the closing line that
 * keeps the new agent waiting. "" when the session has no turns.
 */
export const buildHandoffNote = (transcript: string, summary: string, from: string, folder: string): string => {
  const model = replayTranscript(transcript).model;
  const blocks: string[] = [];
  for (const turn of model.turns) {
    const block = turnText(turn);
    if (block.length > 0) blocks.push(block);
  }
  if (blocks.length === 0) return "";
  const kept: string[] = [];
  let used = 0;
  for (let i = blocks.length - 1; i >= 0; i--) {
    if (kept.length >= NOTE_TURNS) break;
    const block = blocks[i];
    if (kept.length > 0 && used + block.length > NOTE_BUDGET) break;
    kept.push(block);
    used += block.length;
  }
  kept.reverse();
  const leftOut = blocks.length - kept.length;
  const parts: string[] = [];
  parts.push("This session was handed to you from " + from + " by lightcode. Its history follows; continue from where it stopped.");
  if (folder.length > 0) parts.push("Folder: " + folder);
  if (summary.trim().length > 0) parts.push("Summary:\n" + summary.trim());
  const turns: string[] = [];
  if (leftOut > 0) turns.push("(" + String(leftOut) + " earlier " + (leftOut === 1 ? "turn is" : "turns are") + " not included.)");
  turns.push(kept.join("\n\n"));
  parts.push("Recent turns (oldest first):\n" + turns.join("\n\n"));
  parts.push("Reply with one line saying you are ready, then wait for the next message.");
  return parts.join("\n\n");
};
