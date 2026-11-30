// node-only
/**
 * @file `validate` and light's `validateRow` accept and reject the same rows. Opt in with
 * `LIGHT_PARITY=1`: it loads `@lightstart/light/model/adapter`, which is not a dependency of
 * `@lightstart/server`, and passes a field record as a `ModelSchema`, which only node shares by
 * reference.
 */
import { App } from "../app.ts";
import { Reply, json } from "../reply.ts";
import { request } from "../memory/index.ts";
import { validate } from "../validate.ts";
import { done, ok } from "@lightstart/test/assert.ts";

const parityFields: Record<string, import("@lightstart/light/model/types.ts").ModelField> = {
  name: { $type: "string", attribute: false, persist: true, required: true },
  email: { $type: "string", attribute: false, persist: true, format: "email" },
  age: { $type: "number", attribute: false, persist: true, validator: (value: unknown): boolean => typeof value === "number" && value >= 0 },
  tags: { $type: "array", attribute: false, persist: true },
  meta: { $type: "object", attribute: false, persist: true },
  active: { $type: "boolean", attribute: false, persist: true },
  count: { $type: "number", attribute: false, persist: true },
};

type ParityModels = Record<string, import("@lightstart/light/model/types.ts").ModelSchema>;

type ParityCheck = (
  models: ParityModels,
  model: string,
  row: Record<string, unknown>,
) => { valid: boolean; errors: Record<string, string> };

const loadValidateRow = async (): Promise<ParityCheck | null> => {
  try {
    const { validateRow } = await import("@lightstart/light/model/adapter");
    return (models: ParityModels, model: string, row: Record<string, unknown>): { valid: boolean; errors: Record<string, string> } => validateRow(models, model, row);
  } catch {
    return null;
  }
};

const parity = async (): Promise<void> => {
  if (process.env["LIGHT_PARITY"] !== "1") {
    console.log("ok parity: skipped, run node with LIGHT_PARITY=1");
    return;
  }
  const validateRow = await loadValidateRow();
  if (validateRow === null) {
    console.log("ok parity: skipped, @lightstart/light/model/adapter is not a devDependency of @lightstart/server");
    return;
  }
  const models: ParityModels = { $input: parityFields };
  const app = new App().post("/row", (): Reply => json({ ok: true }), [validate({ body: parityFields })]);
  const rows: Record<string, unknown>[] = [
    { name: "n", email: "a@b.co", age: 3, tags: [], meta: {}, active: true, count: 2 },
    { name: "n" },
    {},
    { name: "" },
    { name: "n", email: "x" },
    { name: "n", age: -1 },
    { name: "n", tags: "no" },
    { name: "n", meta: "x" },
    { name: "n", count: "3" },
    { name: "n", age: "3" },
    { name: 1 },
    { name: "n", email: null, tags: null },
    { name: "n", active: 1 },
    { name: "n", active: 0 },
    { name: "n", extra: "kept" },
  ];
  let same = true;
  for (const row of rows) {
    const expected = validateRow(models, "$input", row).valid;
    const reply = await request(app, "POST", "/row", { headers: { "content-type": "application/json" }, body: JSON.stringify(row) });
    if ((reply.status === 200) !== expected) {
      same = false;
      console.log("FAIL parity: " + JSON.stringify(row) + " light=" + String(expected) + " server=" + String(reply.status === 200));
    }
  }
  ok("validateRow and validate accept and reject the same rows", same);
};

await parity();
done();
