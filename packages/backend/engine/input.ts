/**
 * @file What a client sends, checked: a view's query-string parameters
 * coerced to the types their descriptors declare, and a procedure's input
 * validated against its descriptor record.
 */

import { validateRow } from "@lightstart/light/model/adapter";
import type { ModelSchema } from "@lightstart/light/model";

/** Coerce one query-string value to the type its descriptor declares. */
export const coerceParam = (definition: Record<string, unknown>, raw: string): unknown => {
  const type = definition["$type"] ?? "string";
  if (type === "number") {
    const value = Number(raw);
    if (!Number.isFinite(value)) throw new Error(`"${raw}" is not a number`);
    return value;
  }
  if (type === "boolean") return raw === "true" || raw === "1";
  if (type === "array" || type === "object") return JSON.parse(raw);
  return raw;
};

/** Validate a procedure input or a view parameter against a descriptor record. */
export const validateFields = (schema: Record<string, unknown>, data: Record<string, unknown>, operation: "add" | "edit" = "add"): Record<string, unknown> => {
  const { valid, errors } = validateRow({ $input: schema as ModelSchema }, "$input", data, { operation });
  if (!valid) throw new Error(Object.values(errors).join("; "));
  return data;
};

export default { coerceParam, validateFields };
