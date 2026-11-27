/**
 * @file The pty calls (pty.c) under node, for running the member's tests
 * without the native archive. node has no pseudo-terminal of its own, so the
 * child runs under `script` (Linux: `script -qfec <command> /dev/null`,
 * macOS: `script -q /dev/null sh -c <command>`) with the size set by stty
 * before the command. Bytes cross as raw bytes into the caller's buffer, the
 * same as the C side, and the shared wrapper decodes UTF-8. `resize` answers
 * false: `script` gives no way to change the size of a running child.
 */
import { spawn } from "node:child_process";

globalThis.ptyNodeStandIn = true;

let nextHandle = 1n;
const handles = new Map();

const quote = (text) => "'" + String(text).replaceAll("'", "'\\''") + "'";

const envOf = (text) => {
  if (text === "") return process.env;
  const env = {};
  for (const line of String(text).split("\n")) {
    const at = line.indexOf("=");
    if (at > 0) env[line.slice(0, at)] = line.slice(at + 1);
  }
  return env;
};

globalThis.pty_spawn = (argvText, cwd, envText, cols, rows) => {
  const args = String(argvText).split("\n");
  const width = Number(cols) > 0 ? Number(cols) : 80;
  const height = Number(rows) > 0 ? Number(rows) : 24;
  const command = "stty rows " + String(height) + " cols " + String(width) + " 2>/dev/null; " + args.map(quote).join(" ");
  const options = { cwd: cwd === "" ? undefined : String(cwd), env: envOf(String(envText)), stdio: ["pipe", "pipe", "ignore"] };
  let child;
  try {
    child = process.platform === "darwin"
      ? spawn("script", ["-q", "/dev/null", "sh", "-c", command], options)
      : spawn("script", ["-qfec", command, "/dev/null"], options);
  } catch {
    return 0n;
  }
  const handle = nextHandle++;
  const state = { child, chunks: [], offset: 0, ended: false, readEnded: false, exited: false, code: -1 };
  child.stdout.on("data", (chunk) => {
    state.chunks.push(chunk);
  });
  child.on("error", () => {
    state.exited = true;
    state.ended = true;
    if (state.code === -1) state.code = 127;
  });
  child.on("exit", (code, sig) => {
    state.exited = true;
    state.code = sig ? 128 + sig : code === null ? -1 : code;
  });
  child.on("close", () => {
    state.ended = true;
  });
  handles.set(handle, state);
  return handle;
};

globalThis.pty_read = (handle, out) => {
  const state = handles.get(handle);
  if (state === undefined) return -1;
  while (state.chunks.length > 0) {
    const first = state.chunks[0];
    if (state.offset >= first.length) {
      state.chunks.shift();
      state.offset = 0;
      continue;
    }
    const take = Math.min(first.length - state.offset, out.length);
    out.set(first.subarray(state.offset, state.offset + take));
    state.offset += take;
    if (state.offset >= first.length) {
      state.chunks.shift();
      state.offset = 0;
    }
    return take;
  }
  if (state.ended) {
    state.readEnded = true;
    return -1;
  }
  return 0;
};

globalThis.pty_write = (handle, text) => {
  const state = handles.get(handle);
  if (state === undefined) return -1;
  const bytes = Buffer.from(String(text), "utf8");
  state.child.stdin.write(bytes);
  return bytes.length;
};

globalThis.pty_resize = () => -1;

globalThis.pty_exited = (handle) => {
  const state = handles.get(handle);
  return state !== undefined && state.exited ? 1 : 0;
};

globalThis.pty_exit_code = (handle) => {
  const state = handles.get(handle);
  return state !== undefined && state.exited ? state.code : -1;
};

globalThis.pty_eof = (handle) => {
  const state = handles.get(handle);
  return state !== undefined && state.readEnded ? 1 : 0;
};

globalThis.pty_kill = (handle, sig) => {
  const state = handles.get(handle);
  if (state === undefined || state.exited) return;
  state.child.kill(Number(sig));
};

globalThis.pty_close = (handle) => {
  const state = handles.get(handle);
  if (state === undefined) return;
  handles.delete(handle);
  if (!state.exited) {
    state.child.stdin.end();
    state.child.kill("SIGHUP");
  }
};
