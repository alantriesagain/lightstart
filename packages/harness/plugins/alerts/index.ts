// Alerts when a request waits for the user in the request panel (a permission, a question, a plan
// to approve), who may be in another window: the terminal's bell, and a notification either from
// notify-send or written through the terminal itself as an OSC sequence (which reaches the user's
// own terminal locally and over SSH). config.json's "alerts" section is
//   { "bell": true, "notify": true, "on": ["permission", "question"], "notifyCommand": ["notify-send"], "onClick": "guake --show", "expireSeconds": 600, "via": "auto", "terminalProtocol": "auto", "whenFocused": false }
// where `on` names the request categories that alert ("permission", "question", "plan"),
// `notifyCommand` is the program to run (the name and then its arguments) with the title and the
// summary as its last two arguments (notify-send by default; osascript's `display notification`
// on macOS, which has no notify-send), `onClick` is a shell line to run when the notification is
// clicked ("" or absent for none; notify-send waits for the click and says `open`), for example
// "guake --show" to bring the terminal up, and `expireSeconds` is how long the notification stays
// on screen (600 by default; a non-number or a value <= 0 falls back to the default). notify-send
// gets it as -t and runs under coreutils `timeout`, so its process ends even if lightcode quits
// first; another notifyCommand runs as written. `via` picks the notification: "command" runs
// notifyCommand only, "terminal" writes the terminal notification only, "both" does both, and
// "auto" (the default) writes the terminal notification when the session is over SSH
// (SSH_TTY or SSH_CONNECTION set) or the terminal is one known to show it, and runs notifyCommand
// otherwise. `terminalProtocol` is "auto" (the default), "osc777", "osc9" or "osc99"; "auto" reads
// TERM and TERM_PROGRAM: kitty gives osc99, iTerm.app gives osc9, foot, ghostty, wezterm and rxvt
// give osc777, and anything else gets osc777 (an unknown OSC sequence is ignored). `whenFocused`
// false (the default) keeps a request quiet when it opens while the terminal has the focus (its
// focus reports say the user is looking at it); a terminal that sends none alerts as before. A
// request alerts once while it is still open; one answered at once does not. Only the real app alerts: a
// test or a selftest never reaches the user's desktop.

/** The section as config.json may write it: every field `unknown` until it is read. */
interface AlertsSection {
  bell?: unknown;
  notify?: unknown;
  on?: unknown;
  notifyCommand?: unknown;
  onClick?: unknown;
  expireSeconds?: unknown;
  via?: unknown;
  terminalProtocol?: unknown;
  whenFocused?: unknown;
}

/** A word or phrase as one shell argument. */
const quote = (text: string): string => "'" + text.replace(/'/g, "'\\''") + "'";

/** `value` as the list of strings it holds, else `fallback` (a non-empty list). */
/** macOS's notification by AppleScript: the title and the summary are its last two arguments, as notify-send's. */
const OSASCRIPT = ["osascript", "-e", "on run argv", "-e", "display notification (item 2 of argv) with title (item 1 of argv)", "-e", "end run"];

/** Whether `program` is a file in one of PATH's folders. */
const onPath = (api: harness.Api, program: string): boolean => api.fs.env("PATH").split(":").some((dir) => dir.length > 0 && api.fs.stat(dir + "/" + program) !== null);

const stringsOf = (value: unknown, fallback: string[]): string[] => {
  if (!Array.isArray(value)) return fallback;
  const out: string[] = [];
  for (const v of value as unknown[]) out.push(String(v));
  return out.length > 0 ? out : fallback;
};

harness.plugin({
  id: "alerts",
  defaults: () => ({ bell: true, notify: true, on: ["permission", "question"], onClick: "", expireSeconds: 600, via: "auto", terminalProtocol: "auto", whenFocused: false }),
  activate(api) {
    const raw = api.settings.section();
    const section: AlertsSection = raw !== null && typeof raw === "object" ? (raw as AlertsSection) : {};
    const bell = section.bell !== false;
    const notify = section.notify !== false;
    const categories = stringsOf(section.on, ["permission", "question"]);
    const whenFocused = section.whenFocused === true;
    // notify-send where it is installed; on macOS, which has none, its own notifications by osascript.
    const fallback = !onPath(api, "notify-send") && api.fs.stat("/usr/bin/osascript") !== null ? OSASCRIPT : ["notify-send"];
    const command = stringsOf(section.notifyCommand, fallback);
    const onClick = typeof section.onClick === "string" ? section.onClick : "";
    const configured = section.expireSeconds;
    const expireSeconds = typeof configured === "number" && Number.isFinite(configured) && configured > 0 ? configured : 600;
    const program = command[0].slice(command[0].lastIndexOf("/") + 1);
    const notifySend = program === "notify-send";
    const expire = notifySend ? " -t " + String(expireSeconds * 1000) : "";
    const bound = expireSeconds + 5;
    const wrap = notifySend ? "timeout " + String(bound) + " " : "";

    const viaSetting = typeof section.via === "string" ? section.via : "auto";
    const via = ["command", "terminal", "both", "auto"].includes(viaSetting) ? viaSetting : "auto";
    const protocolSetting = typeof section.terminalProtocol === "string" ? section.terminalProtocol : "auto";
    const term = api.fs.env("TERM");
    const termProgram = api.fs.env("TERM_PROGRAM");
    const kitty = term.includes("kitty") || api.fs.env("KITTY_WINDOW_ID").length > 0;
    const iTerm = termProgram === "iTerm.app";
    const osc777Term = ["foot", "ghostty", "wezterm", "rxvt"].some((name) => term.includes(name)) || termProgram === "WezTerm" || termProgram === "ghostty";
    const known = kitty || iTerm || osc777Term;
    const protocol = protocolSetting === "auto" ? (kitty ? "osc99" : iTerm ? "osc9" : "osc777") : protocolSetting;
    const overSsh = api.fs.env("SSH_TTY").length > 0 || api.fs.env("SSH_CONNECTION").length > 0;
    const desktop = via === "command" || via === "both" || (via === "auto" && !overSsh && !known);
    const terminal = via === "terminal" || via === "both" || (via === "auto" && (overSsh || known));

    api.on("requestOpened", (request) => {
      if (!api.state.real() || !categories.includes(request.category)) return;
      if (!whenFocused && api.ui.focused() === true) return;
      if (bell) api.ui.bell();
      if (!notify) return;
      const summary = request.summary.length > 0 ? request.summary : request.name;
      const title = "lightcode: " + request.category;
      if (terminal) api.ui.notify(title, summary, protocol);
      if (!desktop) return;
      const action = onClick.length > 0 && program !== "osascript" ? " -A open=Open" : "";
      const line = command.map(quote).join(" ") + action + expire + " " + quote(title) + " " + quote(summary);
      // A missing notify-send fails quietly: the bell already carried the alert. With onClick,
      // notify-send waits for the click: its `open` runs that line and shows the request. Coreutils'
      // timeout ends notify-send if lightcode quit before the notification expired.
      api.process
        .run(wrap + line, "", onClick.length > 0 ? bound * 1000 : 2000)
        .then((result) => {
          if (onClick.length === 0 || result.out.trim() !== "open") return;
          api.process.run(onClick).catch(() => {});
          api.actions.focus("chat");
          api.chat.showRequest(request.id);
        })
        .catch(() => {});
    });
  },
});
