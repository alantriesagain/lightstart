import assert from "node:assert/strict";
import { describe, it } from "node:test";
import T from "./index.js";
import { checkJson, fromJsonSchema, toJsonSchema } from "./json-schema.js";

/**
 * @param {unknown} schema
 * @param {unknown} value
 */
const validate = (schema, value) => {
  const converted = fromJsonSchema(schema);
  assert.ok("type" in converted, "expected a descriptor");
  return converted.type.validate(value);
};

/**
 * @param {unknown} schema
 */
const problem = (schema) => {
  const converted = fromJsonSchema(schema);
  assert.ok("problem" in converted, "expected a problem");
  return converted.problem;
};

describe("light/types/json-schema: string", () => {
  it("accepts a string and refuses a number without coercing it", () => {
    assert.deepEqual(validate({ type: "string" }, "hi").value, "hi");
    const result = validate({ type: "string" }, 5);
    assert.equal(result.valid, false);
    assert.equal(result.details, "must be a string");
  });

  it("keeps a literal that core's string parser would rewrite", () => {
    for (const text of ["null", "undefined", ""]) {
      const result = validate({ type: "string" }, text);
      assert.equal(result.valid, true, text);
      assert.equal(result.value, text, text);
    }
  });

  it("checks minLength and maxLength by code point", () => {
    assert.equal(validate({ type: "string", minLength: 2 }, "a").valid, false);
    assert.equal(validate({ type: "string", minLength: 1 }, "😀").valid, true);
    assert.equal(validate({ type: "string", maxLength: 2 }, "abc").details, "must be at most 2 characters");
  });

  it("checks pattern and refuses one that does not compile", () => {
    assert.equal(validate({ type: "string", pattern: "^a+$" }, "aaa").valid, true);
    assert.equal(validate({ type: "string", pattern: "^a+$" }, "ab").details, "must match /^a+$/");
    assert.match(problem({ type: "string", pattern: "(" }), /pattern at \$ does not compile/);
  });
});

describe("light/types/json-schema: number and integer", () => {
  it("refuses a numeric string, which core would coerce", () => {
    assert.equal(validate({ type: "number" }, "5").valid, false);
    assert.equal(validate({ type: "number" }, 5).valid, true);
  });

  it("checks minimum, maximum and the exclusive forms", () => {
    assert.equal(validate({ type: "number", minimum: 1 }, 0).details, "must be at least 1");
    assert.equal(validate({ type: "number", maximum: 10 }, 11).details, "must be at most 10");
    assert.equal(validate({ type: "number", exclusiveMinimum: 1 }, 1).valid, false);
    assert.equal(validate({ type: "number", exclusiveMaximum: 10 }, 10).valid, false);
  });

  it("checks multipleOf including a fractional step", () => {
    assert.equal(validate({ type: "number", multipleOf: 2 }, 4).valid, true);
    assert.equal(validate({ type: "number", multipleOf: 2 }, 3).details, "must be a multiple of 2");
    assert.equal(validate({ type: "number", multipleOf: 0.5 }, 1.5).valid, true);
    assert.equal(validate({ type: "number", multipleOf: 0.5 }, 1.3).valid, false);
  });

  it("requires an integer for type integer", () => {
    assert.equal(validate({ type: "integer" }, 2).valid, true);
    assert.equal(validate({ type: "integer" }, 2.5).valid, false);
    assert.equal(validate({ type: "integer" }, 2.5).details, "must be an integer");
  });
});

describe("light/types/json-schema: boolean", () => {
  it("refuses the values core reads as a boolean", () => {
    assert.equal(validate({ type: "boolean" }, true).valid, true);
    assert.equal(validate({ type: "boolean" }, false).valid, true);
    assert.equal(validate({ type: "boolean" }, "yes").valid, false);
    assert.equal(validate({ type: "boolean" }, 1).valid, false);
  });
});

describe("light/types/json-schema: enum and const", () => {
  it("checks enum membership", () => {
    assert.equal(validate({ enum: ["low", "high"] }, "low").valid, true);
    assert.equal(validate({ enum: ["low", "high"] }, "mid").details, 'must be one of ["low","high"]');
  });

  it("checks const, objects included", () => {
    assert.equal(validate({ const: "x" }, "x").valid, true);
    assert.equal(validate({ const: { a: 1 } }, { a: 1 }).valid, true);
    assert.equal(validate({ const: { a: 1 } }, { a: 2 }).valid, false);
  });
});

describe("light/types/json-schema: array", () => {
  it("validates items recursively and reports the index", () => {
    const schema = { type: "array", items: { type: "number", maximum: 10 } };
    assert.equal(validate(schema, [1, 2]).valid, true);
    assert.equal(validate(schema, [1, 11]).details, "[1]: must be at most 10");
  });

  it("checks minItems and maxItems", () => {
    assert.equal(validate({ type: "array", minItems: 2 }, [1]).details, "must have at least 2 items");
    assert.equal(validate({ type: "array", maxItems: 1 }, [1, 2]).details, "must have at most 1 items");
  });
});

describe("light/types/json-schema: object", () => {
  it("checks required and the property's own descriptor", () => {
    const schema = { type: "object", properties: { text: { type: "string", minLength: 1 } }, required: ["text"] };
    assert.equal(validate(schema, { text: "a" }).valid, true);
    assert.equal(validate(schema, {}).details, "text: required");
    assert.equal(validate(schema, { text: "" }).details, "text: must be at least 1 characters");
  });

  it("refuses extra keys when additionalProperties is false", () => {
    const schema = { type: "object", properties: { a: { type: "string" } }, additionalProperties: false };
    assert.equal(validate(schema, { a: "x" }).valid, true);
    assert.equal(validate(schema, { a: "x", b: 1 }).details, "extra key: b");
  });

  it("checks extra keys with a schema when additionalProperties is one", () => {
    const schema = { type: "object", additionalProperties: { type: "number" } };
    assert.equal(validate(schema, { a: 1, b: 2 }).valid, true);
    assert.equal(validate(schema, { a: 1, b: "2" }).details, "b: must be a number");
  });

  it("does not write defaults into the input", () => {
    const schema = {
      type: "object",
      properties: { text: { type: "string", default: "hello" }, count: { type: "number" } },
    };
    const input = { count: 2 };
    const result = validate(schema, input);
    assert.equal(result.valid, true);
    assert.deepEqual(input, { count: 2 });
    assert.deepEqual(result.value, { count: 2 });
  });
});

describe("light/types/json-schema: nesting", () => {
  it("validates objects in arrays in objects with a full path", () => {
    const schema = {
      type: "object",
      properties: {
        groups: {
          type: "array",
          items: {
            type: "object",
            properties: {
              name: { type: "string", minLength: 1 },
              people: { type: "array", items: { type: "object", properties: { age: { type: "number", maximum: 120 } }, required: ["age"] } },
            },
            required: ["name", "people"],
          },
        },
      },
      required: ["groups"],
    };
    const good = { groups: [{ name: "team", people: [{ age: 30 }, { age: 40 }] }] };
    assert.equal(validate(schema, good).valid, true);

    const bad = { groups: [{ name: "team", people: [{ age: 30 }, { age: 130 }] }] };
    assert.equal(validate(schema, bad).details, "groups[0].people[1].age: must be at most 120");

    const missing = { groups: [{ name: "", people: [] }] };
    assert.equal(validate(schema, missing).details, "groups[0].name: must be at least 1 characters");
  });
});

describe("light/types/json-schema: type list and null", () => {
  it("accepts each type in a list and refuses the rest", () => {
    const schema = { type: ["string", "number"] };
    assert.equal(validate(schema, "a").valid, true);
    assert.equal(validate(schema, 1).valid, true);
    assert.equal(validate(schema, true).valid, false);
  });

  it("reads null from the type list as nullable", () => {
    const schema = { type: ["string", "null"] };
    assert.equal(validate(schema, "a").valid, true);
    assert.equal(validate(schema, null).valid, true);
  });

  it("has a null-only type", () => {
    assert.equal(validate({ type: "null" }, null).valid, true);
    assert.equal(validate({ type: "null" }, "x").valid, false);
  });

  it("accepts the nullable extension as an alternative to listing null", () => {
    assert.equal(validate({ type: "string", nullable: true }, null).valid, true);
    assert.equal(validate({ type: "string", nullable: true }, "x").valid, true);
  });
});

describe("light/types/json-schema: combinators", () => {
  it("anyOf matches at least one", () => {
    const schema = { anyOf: [{ type: "string" }, { type: "number" }] };
    assert.equal(validate(schema, "x").valid, true);
    assert.equal(validate(schema, 2).valid, true);
    assert.equal(validate(schema, true).details, "must match at least one schema in anyOf");
  });

  it("oneOf matches exactly one", () => {
    const schema = { oneOf: [{ type: "number", minimum: 0 }, { type: "number", maximum: 10 }] };
    assert.equal(validate(schema, -5).valid, true);
    assert.equal(validate(schema, 20).valid, true);
    assert.equal(validate(schema, 5).details, "must match exactly one schema in oneOf (matched 2)");
    assert.equal(validate(schema, true).details, "must match exactly one schema in oneOf (matched 0)");
  });

  it("allOf requires every member", () => {
    const schema = { allOf: [{ type: "string" }, { minLength: 3 }] };
    assert.equal(validate(schema, "abcd").valid, true);
    assert.equal(validate(schema, "ab").valid, false);
  });
});

describe("light/types/json-schema: refused schemas", () => {
  it("refuses an unsupported keyword and names its path", () => {
    assert.equal(problem({ $ref: "#/x" }), "unsupported keyword $ref at $");
    assert.equal(
      problem({ type: "object", properties: { a: { if: {}, then: {} } } }),
      "unsupported keyword if at $.properties.a",
    );
    assert.equal(problem({ type: "array", items: { patternProperties: {} } }), "unsupported keyword patternProperties at $.items");
  });

  it("refuses a schema that is not an object or is malformed", () => {
    assert.equal(problem(true), "schema must be an object at $");
    assert.equal(problem(null), "schema must be an object at $");
    assert.equal(problem({ type: 5 }), "malformed type at $");
    assert.equal(problem({ type: "money" }), 'unsupported type "money" at $');
    assert.equal(problem({ required: "text" }), "malformed required at $");
    assert.equal(problem({ type: "array", items: [] }), "unsupported keyword items at $ (tuple form)");
  });

  it("accepts descriptive keywords and ignores format", () => {
    const schema = {
      $schema: "https://json-schema.org/draft/2020-12/schema",
      $id: "x",
      $comment: "c",
      title: "T",
      description: "d",
      default: "a",
      examples: ["a"],
      type: "string",
      format: "email",
    };
    assert.equal(validate(schema, "not-an-email").valid, true);
  });
});

describe("light/types/json-schema: realistic WebMCP tool schema", () => {
  const schema = {
    type: "object",
    properties: {
      text: { type: "string", minLength: 1 },
      due: { type: "string" },
      priority: { enum: ["low", "high"] },
    },
    required: ["text"],
    additionalProperties: false,
  };

  it("accepts a valid tool input", () => {
    const value = { text: "Buy milk", priority: "high" };
    assert.deepEqual(validate(schema, value).value, value);
  });

  it("refuses a missing required field, an unknown key and a wrong enum", () => {
    assert.equal(validate(schema, {}).details, "text: required");
    assert.equal(validate(schema, { text: "x", extra: 1 }).details, "extra key: extra");
    assert.equal(validate(schema, { text: "x", priority: "mid" }).valid, false);
    assert.equal(validate(schema, { text: "" }).details, "text: must be at least 1 characters");
  });
});

describe("light/types/json-schema: strictness", () => {
  it("never coerces and never mutates the input", () => {
    const schema = { type: "number" };
    assert.equal(validate(schema, "1").valid, false);
    const input = { text: "x" };
    const frozen = Object.freeze(input);
    assert.equal(validate({ type: "object" }, frozen).valid, true);
    assert.deepEqual(input, { text: "x" });
  });

  it("keeps the value it was given", () => {
    const descriptor = fromJsonSchema({ type: ["string", "number"] });
    assert.ok("type" in descriptor);
    const value = "null";
    const result = descriptor.type.validate(value);
    assert.equal(result.value, value);
    assert.equal(descriptor.type.$type, "union");
  });
});

describe("light/types/json-schema: checkJson", () => {
  it("answers ok with the value, or the problem", () => {
    const schema = { type: "object", properties: { n: { type: "number" } }, required: ["n"] };
    assert.deepEqual(checkJson(schema, { n: 2 }), { ok: true, value: { n: 2 } });
    assert.deepEqual(checkJson(schema, { n: "2" }), { ok: false, problem: "n: must be a number" });
    assert.deepEqual(checkJson({ $ref: "#" }, {}), { ok: false, problem: "unsupported keyword $ref at $" });
  });
});

describe("light/types/json-schema: core observation", () => {
  it("validates what core's props and itemType do not", () => {
    assert.equal(T.object({ props: { n: T.number() } }).validate({ n: "x" }).valid, true);
    assert.equal(validate({ type: "object", properties: { n: { type: "number" } } }, { n: "x" }).valid, false);
  });
});

/**
 * @param {unknown} input
 * @returns {Record<string, unknown>}
 */
const schemaOf = (input) => {
  const schema = toJsonSchema(input);
  assert.ok(!("problem" in schema), "expected a schema");
  return schema;
};

describe("light/types/json-schema: toJsonSchema", () => {
  it("turns a fields record into an object schema with no extra keys", () => {
    const schema = schemaOf({
      text: T.string({ required: true, description: "the task text" }),
      count: T.number({ min: 1, max: 5 }),
    });
    assert.equal(schema.type, "object");
    assert.deepEqual(schema.required, ["text"]);
    assert.equal(schema.additionalProperties, false);
    assert.deepEqual(schema.properties, {
      text: { type: "string", description: "the task text" },
      count: { type: "number", minimum: 1, maximum: 5 },
    });
  });

  it("round-trips through checkJson on valid and invalid values", () => {
    const schema = schemaOf({ text: T.string({ required: true }), count: T.number({ min: 1, max: 5 }) });
    assert.deepEqual(checkJson(schema, { text: "a", count: 2 }), { ok: true, value: { text: "a", count: 2 } });
    assert.equal(checkJson(schema, { count: 2 }).ok, false);
    assert.equal(checkJson(schema, { text: "a", count: 9 }).ok, false);
    assert.equal(checkJson(schema, { text: 5 }).ok, false);
    assert.equal(checkJson(schema, { text: "a", extra: true }).ok, false);
  });

  it("carries nested objects, arrays, unions and nullable", () => {
    const schema = schemaOf(
      T.object({
        props: {
          name: T.string({ required: true }),
          tags: T.array({ itemType: T.string() }),
          kind: T.union({ types: [T.string(), T.number({ integer: true })] }),
          note: T.string({ nullable: true }),
        },
      }),
    );
    assert.equal(schema.type, "object");
    assert.deepEqual(schema.required, ["name"]);
    assert.deepEqual(schema.properties?.tags, { type: "array", items: { type: "string" } });
    assert.deepEqual(schema.properties?.kind, { anyOf: [{ type: "string" }, { type: "integer" }] });
    assert.deepEqual(schema.properties?.note, { type: ["string", "null"] });

    const good = { name: "team", tags: ["a"], kind: 2, note: null };
    assert.equal(checkJson(schema, good).ok, true);
    assert.equal(checkJson(schema, { ...good, kind: true }).ok, false);
    assert.equal(checkJson(schema, { ...good, tags: [1] }).ok, false);
    assert.equal(checkJson(schema, { ...good, name: undefined }).ok, false);
  });

  it("validates an array of objects through items", () => {
    const schema = schemaOf(
      T.array({ itemType: { id: T.string({ required: true }), n: T.number() } }),
    );
    assert.deepEqual(schema.items, {
      type: "object",
      properties: { id: { type: "string" }, n: { type: "number" } },
      required: ["id"],
    });
    assert.equal(checkJson(schema, [{ id: "a", n: 1 }]).ok, true);
    assert.equal(checkJson(schema, [{ n: 1 }]).ok, false);
  });

  it("converts a descriptor fromJsonSchema made back to its schema", () => {
    const original = {
      type: "object",
      properties: { text: { type: "string", minLength: 1 } },
      required: ["text"],
      additionalProperties: false,
    };
    const converted = fromJsonSchema(original);
    assert.ok("type" in converted, "expected a descriptor");
    assert.deepEqual(schemaOf(converted.type), original);
  });

  it("answers a problem for what JSON Schema cannot say", () => {
    for (const input of [
      T.string({ customValidator: (value) => [null, value] }),
      T.one("User"),
      T.date(),
      T.datetime(),
      T.timestamp(),
      T.file(),
    ])
      assert.ok("problem" in toJsonSchema(input), String(input.$type));
  });

  it("refuses input that is neither a descriptor nor a fields record", () => {
    assert.ok("problem" in toJsonSchema(null));
    assert.ok("problem" in toJsonSchema("text"));
  });
});
