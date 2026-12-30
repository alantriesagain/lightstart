// node-only
import { done, eq, ok } from "@lightstart/test/assert.ts";
import { checkLean, findLean } from "../lean/run.ts";
import { writeUnit } from "../lean/write.ts";
import { proveFile, readUnit } from "../prove.ts";
import { example } from "./_helpers.ts";

const lean = await findLean();
const leanOf = (name: string): string => writeUnit(readUnit(example(name))).text.replace(/, from \S+/g, "");

eq("small.js writes the Lean small.ts does", leanOf("js/small.js"), leanOf("small.ts"));
eq("split.js writes the Lean split.ts does", leanOf("js/split.js"), leanOf("split.ts"));

const broken = await proveFile(example("broken.ts"), null);
eq("every broken copy has an input that breaks it", broken.map((r) => r.outcome).join(" "), Array.from({ length: 10 }, () => "broken").join(" "));
eq("the input is a small one", broken[4]?.notes[0]?.text ?? "", "`list[0]` reads or writes outside the array for largest([])");

const tested = await proveFile(example("split.ts"), null);
ok("without Lean nothing is called proven", tested.length === 4 && tested.every((r) => r.outcome === "tested"));

if (lean === null) {
  console.log("Lean is not installed: the proofs themselves were not tested");
} else {
  const [small, split, refused, shapes] = await Promise.all([
    proveFile(example("small.ts"), lean),
    proveFile(example("split.ts"), lean),
    (async () => {
      const written = writeUnit(readUnit(example("broken.ts")));
      return checkLean(lean, written.text, [...written.proofs.keys()]);
    })(),
    proveFile(example("shapes.ts"), lean),
  ]);
  eq("ten small functions are safe with only @proven", small.map((r) => r.outcome).join(" "), Array.from({ length: 10 }, () => "proven").join(" "));
  eq("split is safe, and its theorems are true", split.map((r) => `${r.name}: ${r.outcome}`).join("; "), "split: proven; one part each: proven; adds up: proven; nobody pays much more: proven");
  eq("Lean by itself proves no broken copy", [...refused.proven].join(" "), "");
  ok("and says where each one fails", [...refused.gaps.values()].every((gaps) => gaps.length > 0) && refused.trouble.length === 0);
  eq("less usual code is proven too", shapes.map((r) => `${r.name}: ${r.outcome}`).join("; "), "names: proven; pairs: proven; spread: proven; divide: proven; flags: proven; guarded: proven; between: proven; careless: broken");

  const unit = readUnit(example("unsound.ts"));
  const written = writeUnit(unit);
  const checked = await checkLean(lean, written.text, [...written.proofs.keys()]);
  const proven = unit.theorems.filter((_, i) => checked.proven.has(`theorem_${String(i + 1)}`)).map((t) => t.title);
  eq("Lean proves none of the false theorems", proven.join("; "), "never applies");
  ok("nor that a rule with no value keeps an input out", !checked.proven.has("safe_2"));
  const results = await proveFile(example("unsound.ts"), lean);
  eq("a theorem no input reaches is not called proven", results.find((r) => r.name === "never applies")?.outcome ?? "", "unproven");
}
done();
