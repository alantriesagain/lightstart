// Clipboard history: /clipboard pastes the newest copy into the composer, /clipboard <n> the nth
// (1 is the newest), and its completions list the copies with their first line and size. With
// nothing copied yet it says so; a copy pasted goes to the front of the history again.

harness.plugin({
  id: "clipboard",
  activate(api) {
    const u = harness.util;

    /** The first line of `text`, whitespace collapsed and clipped, for a completion's label. */
    const label = (text: string): string => u.clip((text.split("\n")[0] ?? "").replace(/\s+/g, " ").trim(), 60);

    /** How `text` is sized: its lines when it has more than one, else its characters. */
    const size = (text: string): string => {
      const lines = text.split("\n").length;
      if (lines > 1) return String(lines) + " lines";
      return String(text.length) + (text.length === 1 ? " character" : " characters");
    };

    /** Put `text` in the composer and on the clipboard, which moves it to the front of the history. */
    const paste = (text: string): void => {
      api.composer.insert(text);
      api.clipboard.copy(text);
    };

    api.commands.add({
      name: "/clipboard",
      usage: "[n]",
      help: "paste a past copy",
      complete: (arg) => {
        const query = arg.trim().toLowerCase();
        const out: { value: string; label: string; detail: string }[] = [];
        const history = api.clipboard.history();
        for (let i = 0; i < history.length; i++) {
          const text = history[i];
          const number = String(i + 1);
          if (query.length > 0 && !number.startsWith(query) && !text.toLowerCase().includes(query)) continue;
          out.push({ value: number, label: label(text), detail: size(text) });
        }
        return out;
      },
      run: (arg) => {
        const history = api.clipboard.history();
        if (history.length === 0) {
          api.tell("nothing copied yet");
          return;
        }
        const wanted = arg.trim();
        if (wanted.length === 0) {
          const newest = history[0];
          if (newest !== undefined) paste(newest);
          return;
        }
        const n = Number(wanted);
        if (!Number.isInteger(n) || n < 1) {
          api.tell("/clipboard [n]: paste a past copy");
          return;
        }
        const text = history[n - 1];
        if (text === undefined) {
          api.tell("no copy " + String(n) + ": " + String(history.length) + " in the history");
          return;
        }
        paste(text);
      },
    });
  },
});

export {};
