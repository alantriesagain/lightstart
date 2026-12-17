// The fleet's tools (ASSISTANT.md, The fleet): the live lightcodes, a message into one, and starting
// a new session in a folder through the hub. Any harness that lists this plugin offers them, the
// assistant and the jobs harness among them.

const { str } = harness.util;

const LIVE = { type: "object", properties: {} };

const SEND = {
  type: "object",
  properties: {
    target: { type: "string", description: "A session key from Live or Sessions." },
    text: { type: "string", description: "The message, whole." },
  },
  required: ["target", "text"],
};

const DISPATCH = {
  type: "object",
  properties: {
    folder: { type: "string", description: "The folder the new session works in." },
    prompt: { type: "string", description: "Its first message, sent once the app is up." },
    harness: { type: "string", description: "coding, assistant or jobs; left out, the folder's own." },
    agent: { type: "string", description: "The agent to use; left out, the folder's default." },
    resume: { type: "string", description: "A session to resume; left out, a new one." },
    task: { type: "string", description: "The task it works on, a task id in the folder's project; left out, none." },
    worker: { type: "string", description: "A worker's name, or any to let lightcode pick the least loaded one that runs the agent." },
  },
  required: ["folder", "prompt"],
};

harness.plugin({
  id: "fleet",
  activate(api) {
    api.tools.add({
      name: "Live",
      category: "fleet",
      description:
        "The lightcodes running now with their state, harness, folder and title. Use it to find a session to message; when no hub answers, start one with lightcode --hub.",
      input: LIVE,
      call: async () => {
        const up = await api.hub.ensure(false);
        if (!up) return "No hub answers. Start one with lightcode --hub.";
        const rows = await api.hub.live();
        if (rows.length === 0) return "A hub runs, but no lightcodes are registered with it.";
        const lines: string[] = [];
        for (const l of rows) lines.push(l.key + " " + l.state + " " + l.harness + " " + l.folder + " " + (l.title.length > 0 ? l.title : "(untitled)"));
        return lines.join("\n");
      },
    });

    api.tools.add({
      name: "Send",
      category: "fleet",
      description:
        "Send a message into a running session, by a key from Live or Sessions. It reaches that session as the assistant's message, never the user's, and cannot approve or answer a request for the user. Send only when the user asked for it or agreed.",
      input: SEND,
      call: async (args) => {
        const target = str(args.target).trim();
        const text = str(args.text).trim();
        if (target.length === 0) return "Not sent: it needs a target, a key from Live or Sessions.";
        if (text.length === 0) return "Not sent: it needs text.";
        const answer = await api.hub.send(target, text);
        if (answer.delivered) return "Delivered to " + target + ".";
        if (answer.queued) return "Queued for " + target + ": it is busy, and the message runs when its turn ends.";
        const why = answer.why === "no hub" ? "no hub answers; start one with lightcode --hub" : answer.why.length > 0 ? answer.why : "the hub refused it";
        return "Not sent to " + target + ": " + why + ".";
      },
    });

    api.tools.add({
      name: "Dispatch",
      category: "fleet",
      description:
        "Start a new session in a folder, run by the hub, with the prompt as its first message and, when given, the task it works on; the user watches or takes it over with lightcode --attach <key or pid>. Dispatch only when the user asked for it or agreed.",
      input: DISPATCH,
      call: async (args) => {
        const folder = str(args.folder).trim();
        const prompt = str(args.prompt);
        if (folder.length === 0) return "Not dispatched: it needs a folder.";
        if (prompt.trim().length === 0) return "Not dispatched: it needs a prompt.";
        const answer = await api.hub.dispatch(folder, prompt, str(args.agent), str(args.resume), str(args.task), str(args.worker), str(args.harness));
        if (!answer.ok || answer.pid <= 0) {
          const why = answer.why === "no hub" ? "no hub answers; start one with lightcode --hub" : answer.why.length > 0 ? answer.why : "the hub refused it";
          return "Not dispatched to " + folder + ": " + why + ".";
        }
        return "Dispatched to " + folder + " as pid " + String(answer.pid) + ". Attach with lightcode --attach " + String(answer.pid) + ".";
      },
    });
  },
});

export {};
