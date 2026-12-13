/**
 * @file @lightstart/light/types/json-schema
 * An opt-in bridge from JSON Schema to a `T` descriptor that validates a value
 * strictly: no coercion, no defaults written into the input, and an error for
 * every keyword this module cannot honour. `T` itself is untouched for a
 * project that does not import this module.
 */

import T from "./index.js";

/** @import { TypeDefinition, TypeOptions } from "./types.ts" */

/** @typedef {{ code: string, message: string }} JsonSchemaError */
/** @typedef {{ descriptor: TypeDefinition, check: (value: unknown, valuePath: string) => JsonSchemaError | null }} Built */
/** @typedef {Built | { problem: string }} BuildResult */

const TYPE_NAMES = new Set(["string", "number", "integer", "boolean", "array", "object", "null"]);

const IGNORED = new Set([
  "$schema",
  "$id",
  "$comment",
  "title",
  "description",
  "default",
  "examples",
  "format",
]);

const KNOWN = new Set([
  ...IGNORED,
  "type",
  "enum",
  "const",
  "minLength",
  "maxLength",
  "pattern",
  "minimum",
  "maximum",
  "exclusiveMinimum",
  "exclusiveMaximum",
  "multipleOf",
  "properties",
  "required",
  "additionalProperties",
  "items",
  "minItems",
  "maxItems",
  "anyOf",
  "oneOf",
  "allOf",
  "nullable",
]);

/**
 * @param {unknown} value
 * @returns {value is Record<string, unknown>}
 */
const isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);

/**
 * @param {object} target
 * @param {string} key
 */
const hasOwn = (target, key) => Object.prototype.hasOwnProperty.call(target, key);

/**
 * @param {unknown} value
 * @param {string} name
 */
const matchesType = (value, name) => {
  switch (name) {
    case "null":
      return value === null;
    case "object":
      return isObject(value);
    case "array":
      return Array.isArray(value);
    case "string":
      return typeof value === "string";
    case "number":
      return typeof value === "number" && Number.isFinite(value);
    case "integer":
      return typeof value === "number" && Number.isFinite(value) && Number.isInteger(value);
    case "boolean":
      return typeof value === "boolean";
    default:
      return false;
  }
};

/**
 * @param {string} path
 * @param {string} key
 */
const propertyPath = (path, key) => (path ? `${path}.${key}` : key);

/**
 * @param {string} path
 * @param {number} index
 */
const indexPath = (path, index) => `${path}[${index}]`;

/**
 * @param {string} path
 * @param {string} code
 * @param {string} message
 * @returns {JsonSchemaError}
 */
const fail = (path, code, message) => ({ code, message: path ? `${path}: ${message}` : message });

/**
 * @param {unknown} a
 * @param {unknown} b
 * @returns {boolean}
 */
const deepEqual = (a, b) => {
  if (a === b) return true;
  if (typeof a === "number" && typeof b === "number" && Number.isNaN(a) && Number.isNaN(b)) return true;
  if (a === null || b === null || typeof a !== "object" || typeof b !== "object") return false;
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    return a.every((entry, index) => deepEqual(entry, b[index]));
  }
  const left = /** @type {Record<string, unknown>} */ (a);
  const right = /** @type {Record<string, unknown>} */ (b);
  const keys = Object.keys(left);
  if (keys.length !== Object.keys(right).length) return false;
  return keys.every((key) => hasOwn(right, key) && deepEqual(left[key], right[key]));
};

/**
 * @param {unknown} value
 * @returns {string}
 */
const show = (value) => {
  const text = JSON.stringify(value);
  return text === undefined ? String(value) : text;
};

/**
 * @param {string[]} types
 */
const describeTypes = (types) => {
  if (types.length === 1) {
    const name = types[0];
    return name === "null"
      ? "null"
      : name === "integer"
        ? "an integer"
        : name === "object"
          ? "an object"
          : name === "array"
            ? "an array"
            : `a ${name}`;
  }
  return `one of: ${types.join(", ")}`;
};

/**
 * @param {string} type
 * @returns {TypeDefinition}
 */
const memberDescriptor = (type) => {
  switch (type) {
    case "string":
      return T.string();
    case "number":
    case "integer":
      return T.number();
    case "boolean":
      return T.boolean();
    case "array":
      return T.array();
    case "object":
      return T.object();
    default:
      return T.any();
  }
};

/**
 * @param {unknown} input
 * @param {string} path
 * @returns {BuildResult}
 */
const build = (input, path) => {
  if (!isObject(input)) return { problem: `schema must be an object at ${path}` };
  const schema = input;

  for (const key of Object.keys(schema))
    if (!KNOWN.has(key)) return { problem: `unsupported keyword ${key} at ${path}` };

  for (const name of ["minimum", "maximum", "exclusiveMinimum", "exclusiveMaximum", "multipleOf"]) {
    const value = schema[name];
    if (value !== undefined && !(typeof value === "number" && Number.isFinite(value)))
      return { problem: `malformed ${name} at ${path}` };
  }
  if (typeof schema.multipleOf === "number" && schema.multipleOf <= 0)
    return { problem: `malformed multipleOf at ${path}` };

  for (const name of ["minLength", "maxLength", "minItems", "maxItems"]) {
    const value = schema[name];
    if (value !== undefined && !(typeof value === "number" && Number.isInteger(value) && value >= 0))
      return { problem: `malformed ${name} at ${path}` };
  }

  let pattern = null;
  if (schema.pattern !== undefined) {
    if (typeof schema.pattern !== "string") return { problem: `malformed pattern at ${path}` };
    try {
      pattern = new RegExp(schema.pattern);
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      return { problem: `pattern at ${path} does not compile: ${reason}` };
    }
  }

  /** @type {string[] | null} */
  let typeList = null;
  if (schema.type !== undefined) {
    if (typeof schema.type === "string") typeList = [schema.type];
    else if (Array.isArray(schema.type)) {
      const list = /** @type {unknown[]} */ (schema.type);
      if (!list.every((entry) => typeof entry === "string"))
        return { problem: `malformed type at ${path}` };
      typeList = /** @type {string[]} */ (list);
    } else return { problem: `malformed type at ${path}` };
    if (typeList.length === 0) return { problem: `malformed type at ${path}` };
    for (const name of typeList)
      if (!TYPE_NAMES.has(name)) return { problem: `unsupported type "${name}" at ${path}` };
  }

  let nullableKeyword = false;
  if (schema.nullable !== undefined) {
    if (typeof schema.nullable !== "boolean") return { problem: `malformed nullable at ${path}` };
    nullableKeyword = schema.nullable;
  }
  const nullable = nullableKeyword || (typeList !== null && typeList.includes("null"));

  /** @type {Array<[string, Built]> | null} */
  let propertyEntries = null;
  /** @type {Record<string, TypeDefinition> | undefined} */
  let props;
  if (schema.properties !== undefined) {
    if (!isObject(schema.properties)) return { problem: `malformed properties at ${path}` };
    propertyEntries = [];
    props = {};
    for (const [key, child] of Object.entries(schema.properties)) {
      const built = build(child, `${path}.properties.${key}`);
      if ("problem" in built) return built;
      propertyEntries.push([key, built]);
      props[key] = built.descriptor;
    }
  }

  /** @type {string[] | null} */
  let required = null;
  if (schema.required !== undefined) {
    if (!Array.isArray(schema.required)) return { problem: `malformed required at ${path}` };
    const list = /** @type {unknown[]} */ (schema.required);
    if (!list.every((key) => typeof key === "string"))
      return { problem: `malformed required at ${path}` };
    required = /** @type {string[]} */ (list);
  }

  /** @type {unknown[] | null} */
  let enumValues = null;
  if (schema.enum !== undefined) {
    if (!Array.isArray(schema.enum)) return { problem: `malformed enum at ${path}` };
    enumValues = /** @type {unknown[]} */ (schema.enum);
  }

  const hasConst = hasOwn(schema, "const");
  const constValue = schema.const;

  /** @type {Built | null} */
  let itemsNode = null;
  if (schema.items !== undefined) {
    if (Array.isArray(schema.items))
      return { problem: `unsupported keyword items at ${path} (tuple form)` };
    if (!isObject(schema.items)) return { problem: `malformed items at ${path}` };
    const built = build(schema.items, `${path}.items`);
    if ("problem" in built) return built;
    itemsNode = built;
  }

  /** @type {boolean | Built | null} */
  let additionalProperties = null;
  if (schema.additionalProperties !== undefined)
    if (typeof schema.additionalProperties === "boolean")
      additionalProperties = schema.additionalProperties;
    else if (isObject(schema.additionalProperties)) {
      const built = build(schema.additionalProperties, `${path}.additionalProperties`);
      if ("problem" in built) return built;
      additionalProperties = built;
    } else return { problem: `malformed additionalProperties at ${path}` };

  /**
   * @param {string} name
   * @returns {{ nodes: Built[] | null, problem: string | null }}
   */
  const buildCombinator = (name) => {
    const value = schema[name];
    if (value === undefined) return { nodes: null, problem: null };
    if (!Array.isArray(value)) return { nodes: null, problem: `malformed ${name} at ${path}` };
    const list = /** @type {unknown[]} */ (value);
    /** @type {Built[]} */
    const nodes = [];
    for (let index = 0; index < list.length; index += 1) {
      const built = build(list[index], `${path}.${name}[${index}]`);
      if ("problem" in built) return { nodes: null, problem: built.problem };
      nodes.push(built);
    }
    return { nodes, problem: null };
  };

  const anyOf = buildCombinator("anyOf");
  if (anyOf.problem) return { problem: anyOf.problem };
  const oneOf = buildCombinator("oneOf");
  if (oneOf.problem) return { problem: oneOf.problem };
  const allOf = buildCombinator("allOf");
  if (allOf.problem) return { problem: allOf.problem };

  const minimum = /** @type {number | undefined} */ (schema.minimum);
  const maximum = /** @type {number | undefined} */ (schema.maximum);
  const exclusiveMinimum = /** @type {number | undefined} */ (schema.exclusiveMinimum);
  const exclusiveMaximum = /** @type {number | undefined} */ (schema.exclusiveMaximum);
  const multipleOf = /** @type {number | undefined} */ (schema.multipleOf);
  const minLength = /** @type {number | undefined} */ (schema.minLength);
  const maxLength = /** @type {number | undefined} */ (schema.maxLength);
  const minItems = /** @type {number | undefined} */ (schema.minItems);
  const maxItems = /** @type {number | undefined} */ (schema.maxItems);
  const knownKeys = new Set(propertyEntries ? propertyEntries.map(([key]) => key) : []);

  /**
   * @param {unknown} value
   * @param {string} valuePath
   * @returns {JsonSchemaError | null}
   */
  const check = (value, valuePath) => {
    if (
      typeList !== null &&
      !typeList.some((name) => matchesType(value, name)) &&
      !(nullableKeyword && value === null)
    )
      return fail(valuePath, "type", `must be ${describeTypes(typeList)}`);

    if (hasConst && !deepEqual(value, constValue))
      return fail(valuePath, "const", `must equal ${show(constValue)}`);

    if (enumValues !== null && !enumValues.some((entry) => deepEqual(value, entry)))
      return fail(valuePath, "enum", `must be one of ${show(enumValues)}`);

    if (typeof value === "string") {
      const length = [...value].length;
      if (minLength !== undefined && length < minLength)
        return fail(valuePath, "minLength", `must be at least ${minLength} characters`);
      if (maxLength !== undefined && length > maxLength)
        return fail(valuePath, "maxLength", `must be at most ${maxLength} characters`);
      if (pattern !== null && !pattern.test(value))
        return fail(valuePath, "pattern", `must match ${pattern}`);
    }

    if (typeof value === "number" && Number.isFinite(value)) {
      if (minimum !== undefined && value < minimum)
        return fail(valuePath, "minimum", `must be at least ${minimum}`);
      if (maximum !== undefined && value > maximum)
        return fail(valuePath, "maximum", `must be at most ${maximum}`);
      if (exclusiveMinimum !== undefined && value <= exclusiveMinimum)
        return fail(valuePath, "exclusiveMinimum", `must be greater than ${exclusiveMinimum}`);
      if (exclusiveMaximum !== undefined && value >= exclusiveMaximum)
        return fail(valuePath, "exclusiveMaximum", `must be less than ${exclusiveMaximum}`);
      if (multipleOf !== undefined) {
        const quotient = value / multipleOf;
        if (Math.abs(quotient - Math.round(quotient)) > 1e-9)
          return fail(valuePath, "multipleOf", `must be a multiple of ${multipleOf}`);
      }
    }

    if (Array.isArray(value)) {
      if (minItems !== undefined && value.length < minItems)
        return fail(valuePath, "minItems", `must have at least ${minItems} items`);
      if (maxItems !== undefined && value.length > maxItems)
        return fail(valuePath, "maxItems", `must have at most ${maxItems} items`);
      if (itemsNode !== null)
        for (let index = 0; index < value.length; index += 1) {
          const error = itemsNode.check(value[index], indexPath(valuePath, index));
          if (error) return error;
        }
    }

    if (isObject(value)) {
      if (required !== null)
        for (const key of required)
          if (!hasOwn(value, key)) return fail(propertyPath(valuePath, key), "required", "required");
      if (propertyEntries !== null)
        for (const [key, child] of propertyEntries)
          if (hasOwn(value, key)) {
            const error = child.check(value[key], propertyPath(valuePath, key));
            if (error) return error;
          }
      if (additionalProperties !== null && additionalProperties !== true)
        for (const key of Object.keys(value))
          if (!knownKeys.has(key)) {
            if (additionalProperties === false)
              return {
                code: "additionalProperties",
                message: valuePath ? `${valuePath}: extra key: ${key}` : `extra key: ${key}`,
              };
            const error = additionalProperties.check(value[key], propertyPath(valuePath, key));
            if (error) return error;
          }
    }

    if (anyOf.nodes !== null) {
      const matched = anyOf.nodes.some((node) => node.check(value, valuePath) === null);
      if (!matched) return fail(valuePath, "anyOf", "must match at least one schema in anyOf");
    }

    if (oneOf.nodes !== null) {
      const matches = oneOf.nodes.filter((node) => node.check(value, valuePath) === null).length;
      if (matches !== 1)
        return fail(valuePath, "oneOf", `must match exactly one schema in oneOf (matched ${matches})`);
    }

    if (allOf.nodes !== null)
      for (const node of allOf.nodes) {
        const error = node.check(value, valuePath);
        if (error) return error;
      }

    return null;
  };

  /** @type {import("./types.ts").CustomValidator} */
  const customValidator = (value) => {
    const error = check(value, "");
    return error ? [error.code, error.message] : [null, value];
  };

  /** @type {TypeOptions} */
  const shared = { nullable, customValidator };
  const nonNullTypes = typeList === null ? null : typeList.filter((name) => name !== "null");

  /** @type {TypeDefinition} */
  let descriptor;
  if (nonNullTypes === null || nonNullTypes.length === 0)
    descriptor = T.any(shared);
  else if (nonNullTypes.length === 1) {
    const type = nonNullTypes[0];
    switch (type) {
      case "string":
        descriptor = T.string(shared);
        break;
      case "number":
      case "integer":
        descriptor = T.number({
          ...shared,
          ...(minimum !== undefined ? { min: minimum } : {}),
          ...(maximum !== undefined ? { max: maximum } : {}),
          ...(type === "integer" ? { integer: true } : {}),
        });
        break;
      case "boolean":
        descriptor = T.boolean(shared);
        break;
      case "array":
        descriptor = T.array({
          ...shared,
          ...(itemsNode !== null ? { itemType: itemsNode.descriptor } : {}),
        });
        break;
      case "object":
        descriptor = T.object({
          ...shared,
          ...(props !== undefined ? { props } : {}),
        });
        break;
      default:
        descriptor = T.any(shared);
    }
  } else
    descriptor = T.union({
      ...shared,
      types: nonNullTypes.map((name) => memberDescriptor(name)),
    });

  return { descriptor, check };
};

/**
 * Convert a JSON Schema into a `T` descriptor that validates strictly. Every
 * keyword is either honoured, accepted as description, or refused with a
 * `problem`, so a caller never checks a value against half a schema.
 *
 * @param {unknown} schema
 * @returns {{ type: TypeDefinition } | { problem: string }}
 */
export const fromJsonSchema = (schema) => {
  const built = build(schema, "$");
  if ("problem" in built) return { problem: built.problem };
  return { type: built.descriptor };
};

/**
 * Convert and validate in one step: the answer a caller checking an input
 * against a tool's declared schema wants.
 *
 * @param {unknown} schema
 * @param {unknown} value
 * @returns {{ ok: true, value: unknown } | { ok: false, problem: string }}
 */
export const checkJson = (schema, value) => {
  const converted = fromJsonSchema(schema);
  if ("problem" in converted) return { ok: false, problem: converted.problem };
  const result = converted.type.validate(value);
  if (!result.valid) {
    const problem = typeof result.details === "string" ? result.details : result.error ?? "invalid";
    return { ok: false, problem };
  }
  return { ok: true, value: result.value };
};
