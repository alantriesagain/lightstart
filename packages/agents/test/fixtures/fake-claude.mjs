#!/usr/bin/env node
/**
 * @file A stand-in `claude` for the tests: it speaks Claude Code's `--output-format stream-json`
 * shape (a system init, a streamed text delta, an assistant tool_use, its user tool_result, and a
 * result) for each user message it reads. With `FAKE_CLAUDE_LOG` set it writes its argv and the
 * agent environment variables it saw there first, so the test can check the flags and the removed
 * CLAUDECODE/CLAUDE_CODE_ENTRYPOINT.
 */
import { writeFileSync } from "node:fs";

const log = process.env.FAKE_CLAUDE_LOG;
if (log !== undefined)
  writeFileSync(
    log,
    JSON.stringify({
      argv: process.argv.slice(2),
      claudecode: process.env.CLAUDECODE ?? null,
      entrypoint: process.env.CLAUDE_CODE_ENTRYPOINT ?? null,
    }) + "\n",
  );

const out = (value) => process.stdout.write(JSON.stringify(value) + "\n");

const answer = () => {
  out({ type: "system", subtype: "init", session_id: "fake-session", cwd: process.cwd(), model: "fake", tools: [] });
  out({ type: "stream_event", event: { type: "message_start", message: { id: "msg_1" } } });
  out({ type: "stream_event", event: { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } } });
  out({ type: "stream_event", event: { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "5" } } });
  out({ type: "stream_event", event: { type: "content_block_stop", index: 0 } });
  out({ type: "assistant", message: { id: "msg_1", role: "assistant", content: [{ type: "tool_use", id: "tool-1", name: "mcp__program__add", input: { a: 2, b: 3 } }] } });
  out({ type: "user", message: { role: "user", content: [{ type: "tool_result", tool_use_id: "tool-1", content: [{ type: "text", text: "5" }] }] } });
  out({ type: "result", subtype: "success", terminal_reason: "end_turn", result: "5", is_error: false });
};

let buffer = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk) => {
  buffer += chunk;
  let newline = buffer.indexOf("\n");
  while (newline >= 0) {
    const line = buffer.slice(0, newline).trim();
    buffer = buffer.slice(newline + 1);
    if (line.length > 0)
      try {
        const message = JSON.parse(line);
        if (message.type === "user") answer();
        else if (message.type === "control_request" && message.request?.subtype === "interrupt") {
          out({ type: "control_response", response: { subtype: "success", request_id: message.request_id, response: {} } });
          out({ type: "result", subtype: "error", terminal_reason: "aborted_streaming", result: "", is_error: true });
        }
      } catch {
      }

    newline = buffer.indexOf("\n");
  }
});
process.stdin.on("end", () => process.exit(0));
