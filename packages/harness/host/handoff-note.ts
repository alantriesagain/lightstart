// Claude Code, opencode or another agent after /handoff: lightcode's handoff note, the session's
// summary and its recent turns, sent as the first message from lightcode.
import type { SessionController } from "./session.ts";
import { buildHandoffNote } from "../conversation/handoff-note.ts";
import { fromHeader } from "../hub/protocol.ts";
import { identity } from "../identity.ts";

/** Send agent `to` the handoff note for session `s`, handed over from agent `from`. */
export const sendHandoffNote = (s: SessionController, from: string, _to: string): void => {
  const journal = s.journal;
  const records = s.records;
  if (journal === null || records === null) return;
  const id = journal.meta.id;
  if (id.length === 0) return;
  const transcript = records.transcript(id, s.conversation.folder);
  const note = buildHandoffNote(transcript, journal.meta.summary, from, s.conversation.folder);
  if (note.length === 0) return;
  s.conversation.send(fromHeader(identity.name + " handoff") + "\n\n" + note, [], "handoff");
};
