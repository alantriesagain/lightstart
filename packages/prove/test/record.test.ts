// node-only
/** @file Recorded proofs: they stand in for Lean while nothing they depend on changed, and for nothing else. */

import { copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { done, eq, ok } from "@lightstart/test/assert.ts";
import { findLean, libraryKey } from "../lean/run.ts";
import { writeUnit } from "../lean/write.ts";
import { proveFile, readUnit } from "../prove.ts";
import { hashOf, openRecords } from "../record.ts";
import { example } from "./_helpers.ts";

const folder = mkdtempSync(join(tmpdir(), "light-prove-"));
const source = join(folder, "split.ts");
const file = join(folder, "proofs.json");

const outcomes = async (lean: Awaited<ReturnType<typeof findLean>>, fresh = false): Promise<string> => {
  const records = openRecords(fresh);
  const results = await proveFile(source, lean, { records });
  records.save();
  return results.map((r) => r.outcome).join(" ");
};

try {
  writeFileSync(join(folder, "package.json"), '{ "type": "module" }\n');
  copyFileSync(example("split.ts"), source);
  copyFileSync(example("split.proof.ts"), join(folder, "split.proof.ts"));
  const text = readFileSync(source, "utf8");

  eq("without Lean or a record nothing is proven", await outcomes(null), "tested tested tested tested");
  ok("and nothing is recorded", !existsSync(file));

  const lean = await findLean();
  if (lean === null) writeFileSync(file, JSON.stringify({ "split.ts": { hash: hashOf(writeUnit(readUnit(source)).text, libraryKey()), proven: ["split", '"one part each"', '"adds up"', '"nobody pays much more"'] } }));
  else eq("Lean proves them", await outcomes(lean), "proven proven proven proven");
  eq("the record names each", (JSON.parse(readFileSync(file, "utf8")) as Record<string, { proven: string[] }>)["split.ts"]?.proven.join("; ") ?? "", 'split; "one part each"; "adds up"; "nobody pays much more"');
  eq("the record is enough without Lean", await outcomes(null), "proven proven proven proven");
  eq("unless it is not to be believed", await outcomes(null, true), "tested tested tested tested");

  writeFileSync(source, `// moved down a line\n${text}`);
  eq("a comment changes no proof", await outcomes(null), "proven proven proven proven");
  writeFileSync(source, text.replace("people", "guests").replaceAll("people", "guests").replace("% guests", "% guests + 0"));
  eq("a change of the code does", await outcomes(null), "tested tested tested tested");
  writeFileSync(source, text);
  eq("and what Lean did not see again stays recorded", await outcomes(null), "proven proven proven proven");

  copyFileSync(source, join(folder, "gone.ts"));
  const records = openRecords();
  records.write(join(folder, "gone.ts"), { hash: "0", proven: ["split"] });
  rmSync(join(folder, "gone.ts"));
  records.save();
  eq("a source that is gone leaves the record", Object.keys(JSON.parse(readFileSync(file, "utf8")) as object).join(), "split.ts");
} finally {
  rmSync(folder, { recursive: true, force: true });
}

done();
