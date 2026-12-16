// A session handed to the light agent (/handoff light-agent): the transcript lightcode kept for the
// session, converted to the light agent's own messages so its session starts with the conversation.
// A turn's prompt text becomes a user message; its text items become text parts and its calls
// become tool_call parts (the agent's call id, its tool and its input as JSON). A call's result
// goes in the following user message as a tool_result part, with its text and error flag; a call
// with no result gets an interrupted result, as a loaded session's cut-off batch does. Thinking
// (no provider signature), images whose file is gone, subagent internals (their call stays),
// requests, usage and todos are dropped. A seed over 4 MB keeps its most recent turns that fit,
// and starts with a user text part saying earlier turns were left out.
import { existsSync, readFileSync } from "node:fs";
import { extname } from "node:path";
import { replayTranscript } from "../../conversation/transcript.ts";
import { TEXT, TOOL, TODO } from "../../conversation/model.ts";
import type { Item, Turn } from "../../conversation/model.ts";
import { IMAGE, Message, Part, TOOL_CALL, TOOL_RESULT, textPart } from "../model/message.ts";
import { partJson } from "../model/message.ts";

/** The largest seed kept whole; past it the most recent turns that fit are. */
const MAX_SEED = 4 * 1024 * 1024;

const mediaOf = (path: string): string => {
  const ext = extname(path).toLowerCase();
  if (ext === ".jpg" || ext === ".jpeg") return "image/jpeg";
  if (ext === ".gif") return "image/gif";
  if (ext === ".webp") return "image/webp";
  return "image/png";
};

/** An image part for `path` when the file is still there, null else. */
const imageAt = (path: string): Part | null => {
  if (path.length === 0 || !existsSync(path)) return null;
  try {
    const p = new Part(IMAGE);
    p.mediaType = mediaOf(path);
    p.data = readFileSync(path).toString("base64");
    return p;
  } catch {
    return null;
  }
};

/** The call id the transcript knows an item by: its tool use id when it has one, else its id. */
const callIdOf = (item: Item): string => (item.toolUseId.length > 0 ? item.toolUseId : item.id);

/** A turn's messages: its prompt, its text and calls, then their results. */
const messagesOfTurn = (turn: Turn, userId: () => string, assistantId: () => string): Message[] => {
  const out: Message[] = [];
  const prompt = turn.prompt;
  if (prompt !== null && (prompt.text.length > 0 || prompt.imagePaths.length > 0)) {
    const user = new Message("user", userId());
    if (prompt.text.length > 0) user.parts.push(textPart(prompt.text));
    for (const path of prompt.imagePaths) {
      const image = imageAt(path);
      if (image !== null) user.parts.push(image);
    }
    if (user.parts.length > 0) out.push(user);
  }
  const assistant = new Message("assistant", assistantId());
  for (const item of turn.body.children) {
    if (item.kind === TEXT && item.text.length > 0) {
      assistant.parts.push(textPart(item.text));
      continue;
    }
    if (item.kind !== TOOL || item.category === TODO) continue;
    const call = new Part(TOOL_CALL);
    call.callId = callIdOf(item);
    call.name = item.name.length > 0 ? item.name : item.tool;
    call.inputJson = item.input !== null && item.input !== undefined ? JSON.stringify(item.input) : "{}";
    assistant.parts.push(call);
  }
  if (assistant.parts.length > 0) out.push(assistant);
  if (out.length === 0) return out;
  // Every call of the assistant message, answered or not, in the user message after it.
  const answers = new Message("user", userId());
  for (const part of assistant.parts) {
    if (part.kind !== TOOL_CALL) continue;
    const result = new Part(TOOL_RESULT);
    result.callId = part.callId;
    result.name = part.name;
    if (itemResult(turn, part.callId) !== null) {
      const found = itemResult(turn, part.callId);
      result.text = found !== null ? found.text : "";
      result.isError = found !== null && found.isError;
    } else {
      result.text = "interrupted";
      result.isError = true;
    }
    answers.parts.push(result);
  }
  if (answers.parts.length > 0) out.push(answers);
  return out;
};

/** The result of the call `id` in `turn`, null when it has none. */
const itemResult = (turn: Turn, id: string): { text: string; isError: boolean } | null => {
  for (const item of turn.body.children) {
    if (item.kind !== TOOL || callIdOf(item) !== id || item.result === null) continue;
    return { text: item.result.text, isError: item.result.isError };
  }
  return null;
};

const sizeOf = (messages: Message[]): number => {
  let size = 0;
  for (const m of messages) {
    size += m.role.length + 32;
    for (const p of m.parts) size += partJson(p).length;
  }
  return size;
};

/** The light agent messages a seed holds. */
export const seedMessages = (text: string): Message[] => {
  if (text.trim().length === 0) return [];
  const model = replayTranscript(text).model;
  let userSeq = 0;
  let assistantSeq = 0;
  const groups: Message[][] = [];
  for (const turn of model.turns) groups.push(messagesOfTurn(turn, () => "u" + String(++userSeq), () => "m" + String(++assistantSeq)));
  if (text.length > MAX_SEED) {
    const kept: Message[][] = [];
    let size = 0;
    for (let i = groups.length - 1; i >= 0; i--) {
      const next = sizeOf(groups[i]);
      if (kept.length > 0 && size + next > MAX_SEED) break;
      kept.unshift(groups[i]);
      size += next;
    }
    if (kept.length < groups.length) {
      const note = new Message("user", "seed-note");
      note.parts.push(textPart("Earlier turns were left out to fit the seed."));
      kept.unshift([note]);
    }
    groups.length = 0;
    for (const g of kept) groups.push(g);
  }
  const out: Message[] = [];
  for (const g of groups) for (const m of g) out.push(m);
  return out;
};
