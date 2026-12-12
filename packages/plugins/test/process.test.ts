/**
 * @file A plugin's process: its lines arrive in a batch, its exit is said once, and a command that
 * cannot run ends the handle instead of leaving it alive.
 */
import { PluginProcess } from "../process.ts";
import { done, eq, ok } from "@lightstart/test/assert.ts";

const wait = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

const main = async (): Promise<void> => {
  const p = new PluginProcess(1, "test");
  const lines: string[] = [];
  let exit = -2;
  p.onLines = (batch) => {
    for (const line of batch) lines.push(line);
  };
  p.onExit = (code) => {
    exit = code;
  };
  eq("it starts", p.start(["sh", "-c", "printf 'one\\ntwo\\n'; exit 3"], ""), "");
  for (let i = 0; i < 100 && exit === -2; i++) await wait(20);
  eq("its lines", lines.join("|"), "one|two");
  eq("its exit", String(exit), "3");
  ok("and it is not alive", !p.alive);

  const missing = new PluginProcess(2, "test");
  let missingExit = -2;
  let error = "";
  missing.onExit = (code) => {
    missingExit = code;
  };
  missing.onError = (text) => {
    error = text;
  };
  eq("a missing command starts env", missing.start(["native-no-such-command"], ""), "");
  for (let i = 0; i < 100 && missingExit === -2; i++) await wait(20);
  ok("the failed command ends, with its error", !missing.alive && missingExit !== -2 && error.length > 0);
  const big = new PluginProcess(3, "test");
  const bigLines: string[] = [];
  let bigExit = -2;
  big.onLines = (batch) => {
    for (const line of batch) bigLines.push(line);
  };
  big.onExit = (code) => {
    bigExit = code;
  };
  const script = "printf 'short one\\n'; printf '{\"id\":\"abc\",\"image\":\"'; head -c 6291456 /dev/zero | tr '\\0' 'A'; printf '\"}\\n'; head -c 3145728 /dev/zero | tr '\\0' 'B'; printf '\\nshort two\\n'";
  eq("the big child starts", big.start(["sh", "-c", script], ""), "");
  for (let i = 0; i < 600 && bigExit === -2; i++) await wait(20);
  eq("the big child ends", String(bigExit), "0");
  eq("its four lines arrive in order", String(bigLines.length), "4");
  eq("the first line", bigLines[0], "short one");
  const parsed: unknown = JSON.parse(bigLines[1]);
  ok("the JSON line is an object", typeof parsed === "object" && parsed !== null && !Array.isArray(parsed));
  const record = parsed as Record<string, unknown>;
  const id = record.id;
  eq("its id survives", typeof id === "string" ? id : "?", "abc");
  ok("its image is cut", typeof record.image === "string" && record.image.includes("[light cut "));
  ok("the plain line is cut with the mark", bigLines[2].endsWith("characters]") && bigLines[2].length < 3 * 1024 * 1024);
  eq("the last line", bigLines[3], "short two");
  // A line written before the process starts (a device's ssh starts after the device is ready) waits
  // and goes first once it does, in order.
  const late = new PluginProcess(4, "test");
  const echoed: string[] = [];
  let lateExit = -2;
  late.onLines = (batch) => {
    for (const line of batch) echoed.push(line);
  };
  late.onExit = (code) => {
    lateExit = code;
  };
  late.write("first");
  late.write("second");
  eq("it starts after its first lines were written", late.start(["sh", "-c", "head -n 3"], ""), "");
  late.write("third");
  for (let i = 0; i < 100 && lateExit === -2; i++) await wait(20);
  eq("the lines written before the start arrive first, in order", echoed.join("|"), "first|second|third");
  done();
};

main().catch((err: unknown) => {
  console.log("FAIL " + (err instanceof Error ? err.message : String(err)));
  process.exit(1);
});
