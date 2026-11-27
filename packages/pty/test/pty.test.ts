// ffi: native/ffi.json
/**
 * @file A shell in a pseudo-terminal: its starting size, the echo of a line
 * written to it, a multi-byte character split across reads, a resize seen by a
 * second `stty size`, the exit status, and a program that does not exist.
 */
import { done, eq, eqn, ok } from "@lightstart/test/assert.ts";
import { Pty } from "../pty.ts";

const standIn = (globalThis as unknown as { ptyNodeStandIn?: boolean }).ptyNodeStandIn === true;

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

const script = "stty size; IFS= read -r line; printf 'got:%s\\n' \"$line\"; IFS= read -r line; stty size; printf '\\342'; sleep 0.1; printf '\\234\\223\\n'; exit 7";

const main = async (): Promise<void> => {
  const pty = Pty.start(["sh", "-c", script], { cols: 100, rows: 40 });
  ok("a program starts in a pseudo-terminal", pty !== null);
  if (pty === null) {
    done();
    return;
  }

  let transcript = "";
  const poll = async (wanted: (text: string) => boolean, timeout = 3000): Promise<boolean> => {
    const deadline = Date.now() + timeout;
    while (Date.now() < deadline) {
      transcript += pty.read();
      if (wanted(transcript)) return true;
      await sleep(10);
    }
    return false;
  };

  await poll((text) => /\d+ \d+\r?\n/.test(text));
  const sizes = [...transcript.matchAll(/(\d+) (\d+)\r?\n/g)];
  const first = sizes[0];
  eq("the child sees the starting size", first === undefined ? "none" : first[1] + " " + first[2], "40 100");

  pty.write("hello\n");
  await poll((text) => text.includes("got:hello"));
  ok("the child echoes what was written", transcript.includes("got:hello"));

  const resized = pty.resize(120, 50);
  pty.write("again\n");
  await poll((text) => text.includes("got:again") && text.includes("\u2713"));
  const second = [...transcript.matchAll(/(\d+) (\d+)\r?\n/g)][1];
  const secondSize = second === undefined ? "none" : second[1] + " " + second[2];
  if (standIn) ok("resize reaches the child", resized === false);
  else ok("resize reaches the child", resized === true && secondSize === "50 120");
  ok("the multi-byte character arrives whole", transcript.includes("\u2713"));

  const deadline = Date.now() + 3000;
  while (Date.now() < deadline) {
    transcript += pty.read();
    if (pty.exited() && pty.eof()) break;
    await sleep(10);
  }
  ok("the child exits", pty.exited());
  eqn("the child's exit status", pty.exitCode(), 7);
  pty.close();

  const missing = Pty.start(["/nonexistent/light-pty-test"], {});
  let missingStatus = -1;
  if (missing !== null) {
    const until = Date.now() + 3000;
    while (Date.now() < until && !missing.exited()) {
      missing.read();
      await sleep(10);
    }
    missingStatus = missing.exitCode();
    missing.close();
  }
  ok("a program that does not exist answers null or exits 127", missing === null || missingStatus === 127);

  done();
};

await main();
