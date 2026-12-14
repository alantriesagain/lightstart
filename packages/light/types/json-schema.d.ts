/**
 * @file The types of `json-schema.js` for TypeScript callers: a JSON Schema into a strict `T`
 * descriptor, and a value checked against a schema in one answer.
 */
import type { TypeDefinition } from "./types.ts";

/** A `T` descriptor that checks a value strictly against the schema, or what keeps the schema from being checked. */
export declare const fromJsonSchema: (schema: unknown) => { type: TypeDefinition } | { problem: string };

/** The schema converted and the value checked: the value as given when it is right, else the first problem with its path. */
export declare const checkJson: (schema: unknown, value: unknown) => { ok: true; value: unknown } | { ok: false; problem: string };

/** A `T` descriptor (or a plain fields record) as JSON Schema, or what keeps it from being expressed. */
export declare const toJsonSchema: (input: unknown) => Record<string, unknown> | { problem: string };
