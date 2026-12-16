// The session's journal, for the agent and the user: the Note tool records what matters as it
// happens (a decision and why, a finding, an outcome, a blocker, something to remember), and /note
// keeps the user's own note under the "user" tag. Both go through api.records.note, false when the
// session is not journaled (records off, as with --ephemeral).

const { str } = harness.util;

const AGENT_TAGS = ["decision", "finding", "outcome", "blocker", "remember"];

const INPUT = {
  type: "object",
  properties: {
    tag: { type: "string", enum: AGENT_TAGS, description: "What kind of note it is: a decision, a finding, an outcome, a blocker, or something the user asked to remember." },
    text: { type: "string", description: "The note itself, one short self-contained sentence or two." },
  },
  required: ["tag", "text"],
};

harness.plugin({
  id: "note",
  activate(api) {
    api.tools.add({
      name: "Note",
      category: "note",
      description:
        "Record what matters about this session as it happens: a decision and why, a finding, an outcome, a blocker, or something the user asked you to remember. One short self-contained note per call, not a log of every step.",
      input: INPUT,
      call: (args) => {
        const tag = str(args.tag);
        const text = str(args.text).trim();
        if (!AGENT_TAGS.includes(tag)) return "The note was not kept: the tag must be one of " + AGENT_TAGS.join(", ") + ".";
        if (text.length === 0) return "The note was not kept: it needs text.";
        if (!api.records.note(tag as "decision" | "finding" | "outcome" | "blocker" | "remember", text, "agent")) return "The note was not kept: this session has no journal.";
        return "Noted as a " + tag + ".";
      },
    });

    api.commands.add({
      name: "/note",
      usage: "<text>",
      help: "note a decision, a finding, an outcome, a blocker, or something to remember",
      run: (text) => {
        const kept = text.trim().length > 0 && api.records.note("user", text, "user");
        api.ui.notice(text.trim().length === 0 ? "/note <text>: record a decision, a finding, an outcome, a blocker, or something to remember" : kept ? "Note kept." : "The note was not kept: this session has no journal.");
      },
    });
  },
});

export {};
