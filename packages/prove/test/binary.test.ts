// node-only
/** @file The comparison of a native binary with Node: the same answers, a binary that answers otherwise, and what cannot be compared. */

import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { done, eq, ok } from "@lightstart/test/assert.ts";
import { proveFile } from "../prove.ts";
import { findScriptc } from "../try/binary.ts";
import { example } from "./_helpers.ts";

const scriptc = findScriptc(example("small.ts"));
ok("the project's scriptc is found", scriptc !== null);

if (scriptc !== null) {
  for (const name of ["small.ts", "numbers.ts"]) {
    const results = await proveFile(example(name), null, { scriptc });
    eq(`every function of ${name} answers the same as a binary`, results.filter((r) => (r.binary ?? 0) < 50).map((r) => `${r.name}: ${r.notes[0]?.text ?? ""}`).join("; "), "");
  }
  const words = await proveFile(example("js/words.js"), null, { scriptc });
  ok("code scriptc cannot compile is named when it stops the binary", words.length === 1 && words[0]?.outcome === "broken" && /^the binary stops where Node answers .*Intl\.Collator.*words\.js:3\]/.test(words[0].notes[0]?.text ?? ""));
  const boxes = (await proveFile(example("ranges.ts"), null, { scriptc })).find((r) => r.name === "boxArea");
  eq("a class cannot be written out, so it is not compared", `${boxes?.outcome ?? ""}: ${boxes?.notes[0]?.text ?? ""}`, "tested: the binary was not compared: a Box has more than plain fields");
}

const folder = mkdtempSync(join(tmpdir(), "light-prove-"));
try {
  const wrong = join(folder, "scriptc");
  writeFileSync(wrong, '#!/bin/sh\nprintf "#!/bin/sh\\necho wrong\\n" > "$4"\nchmod +x "$4"\n');
  chmodSync(wrong, 0o755);
  const results = await proveFile(example("numbers.ts"), null, { scriptc: wrong });
  ok("a binary that answers otherwise is reported", results.every((r) => r.outcome === "broken" && r.binary === null));
  ok("with the input and both answers", /^the binary answers wrong where Node answers \S+ for toLow\(/.test(results[0]?.notes[0]?.text ?? ""));
} finally {
  rmSync(folder, { recursive: true, force: true });
}

done();
