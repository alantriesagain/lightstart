#!/usr/bin/env node
/**
 * @file A stand-in ACP agent for the tests: it replays a recorded exchange (lightcode's
 * `test/fixtures/acp-opencode.ndjson`, whose lines are `{dir: "out" | "in", raw}`). Each message
 * the client writes finds the next recorded message of the same method and plays the agent's
 * recorded messages that follow, rewriting the ids to the client's. It takes `--replay <file>`.
 */
import { readFileSync } from "node:fs";

const at = process.argv.indexOf("--replay");
const records =
  at >= 0
    ? readFileSync(process.argv[at + 1], "utf8")
        .trim()
        .split("\n")
        .map((line) => JSON.parse(line))
        .map((r) => ({ dir: r.dir, raw: r.raw, m: JSON.parse(r.raw) }))
    : [];

const BOUNDARIES = ["session/prompt", "session/load", "initialize"];
let position = -1;
let folder = "/tmp/PROJECT";
const ids = new Map();

const writeLine = (text) => process.stdout.write(text + "\n");

const replay = (m) => {
  if (m.params !== undefined && m.params.cwd !== undefined) folder = m.params.cwd;
  let found = -1;
  for (let i = position + 1; i < records.length && found < 0; i++) {
    const r = records[i];
    if (r.dir !== "out") continue;
    if (r.m.method === m.method) found = i;
    else if (BOUNDARIES.includes(r.m.method) && !BOUNDARIES.includes(m.method)) break;
  }
  if (found < 0) {
    if (m.id !== undefined && m.method !== undefined) writeLine(JSON.stringify({ jsonrpc: "2.0", id: m.id, error: { code: -32601, message: "not in the recording: " + m.method } }));
    return;
  }
  position = found;
  if (records[found].m.id !== undefined && m.id !== undefined) ids.set(records[found].m.id, m.id);
  for (let i = found + 1; i < records.length && records[i].dir === "in"; i++) {
    const r = records[i];
    const raw = r.raw.split("/tmp/PROJECT").join(folder);
    if (r.m.method === undefined && r.m.id !== undefined) {
      if (!ids.has(r.m.id)) continue;
      writeLine(JSON.stringify({ ...JSON.parse(raw), id: ids.get(r.m.id) }));
    } else
      writeLine(raw);

  }
};

let buffer = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk) => {
  buffer += chunk;
  let newline = buffer.indexOf("\n");
  while (newline >= 0) {
    const line = buffer.slice(0, newline).trim();
    buffer = buffer.slice(newline + 1);
    if (line.length > 0) replay(JSON.parse(line));
    newline = buffer.indexOf("\n");
  }
});
process.stdin.on("end", () => process.exit(0));
