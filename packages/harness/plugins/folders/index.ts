// The session's folders, for the user: /add-folder adds one the agent may write in (ASSISTANT.md,
// Folders and access). Its path may start with ~ or be relative to the session's first folder; with
// no path it lists the folders the session has. The agent gets an added folder when its turn ends,
// on the same session.

harness.plugin({
  id: "folders",
  activate(api) {
    const list = (): string => api.folders.list().join(", ");
    api.commands.add({
      name: "/add-folder",
      usage: "[path]",
      help: "add a folder the agent may write in (no path lists them)",
      run: (arg) => {
        const typed = arg.trim();
        if (typed.length === 0) {
          api.tell("folders: " + list());
          return;
        }
        const home = api.fs.home();
        const first = api.folders.list()[0] ?? "";
        const expanded = typed === "~" ? home : typed.startsWith("~/") ? home + typed.slice(1) : typed;
        const path = expanded.startsWith("/") ? expanded : first + "/" + expanded;
        if (!api.folders.add(path)) {
          api.tell(path + " was not added: it is not a folder, or the session already has it");
          return;
        }
        api.tell(path + " added; the agent gets it when its turn ends");
      },
    });
  },
});

export {};
