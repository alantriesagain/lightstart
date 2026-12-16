// The light agent after /handoff: the session's transcript becomes its history when it starts.
import type { SessionController } from "./session.ts";

/** Seed the light agent's next session/new with session `s`'s transcript (handed over from agent `from`). */
export const seedNextStart = (s: SessionController, from: string): void => {
  const records = s.records;
  const journal = s.journal;
  if (records === null || journal === null) return;
  // The lines written so far belong to the outgoing agent (a memory store keys them by it).
  const text = records.records.transcript(from, journal.meta.id);
  if (text.length === 0) return;
  s.conversation.seed = text;
};
