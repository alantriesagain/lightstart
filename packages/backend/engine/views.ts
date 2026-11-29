/**
 * @file Views are named, authorised SELECTs. SQLite views take no parameters,
 * so a view is this module's object: one SQL statement whose client parameters
 * are descriptors, whose `:auth.id` and `:auth.role` are bound by the server,
 * and whose answer is one JSON array built by the SQLite driver. Every model
 * gets a default view scoped by the backend's policy.
 */

import { HttpError } from "@lightstart/server";
import { buildCountSQL, buildSelectSQL, quoteIdent } from "@lightstart/light/model/sql-builder";
import type { SqlQueryOptions } from "@lightstart/light/model/sql-builder";
import { parseOrder } from "@lightstart/light/model/adapter";
import { arrayFieldsOf } from "@lightstart/light/model/sql";
import type { SqlDatabase } from "@lightstart/sqlite";
import type { ModelSchema, WhereClause } from "@lightstart/light/model";

import { coerceParam } from "./input.ts";
import { lightSchema } from "./light-schema.ts";

import type { Policy, Schema, User, ViewDefinition, ViewSpec } from "../index.ts";

/** A view's author-facing definition. */
export const defineView = (spec: ViewSpec): ViewDefinition => {
  if (typeof spec?.name !== "string" || spec.name === "") throw new TypeError("a view needs a name");
  if (typeof spec.sql !== "string" || spec.sql === "") throw new TypeError(`view "${spec.name}" needs SQL`);
  return {
    name: spec.name,
    sql: spec.sql,
    params: spec.params ?? {},
    auth: spec.auth ?? "user",
    ownerField: spec.ownerField ?? null,
    publicFields: null,
    reads: Array.isArray(spec.reads) ? spec.reads : [],
    generated: false,
  };
};

/**
 * The view each model gets from its schema: a read of its readable columns,
 * scoped by the backend's `policy`. A model whose read level is "none" gets
 * no view, as one with no write level gets no write procedure.
 */
export const defaultViews = (models: Record<string, Schema>, policy: Policy): Map<string, ViewDefinition> => {
  const views = new Map<string, ViewDefinition>();
  for (const [model, schema] of Object.entries(models)) {
    if (model.startsWith("$")) continue;
    const level = policy.level(schema, "read");
    if (level === "none") continue;
    const owner = level === "owner" || level === "self";
    views.set(model, {
      name: model,
      sql: `SELECT * FROM ${quoteIdent(model)}`,
      params: {},
      auth: level === "public" ? "public" : "user",
      ownerField: owner ? policy.ownerField(schema) : null,
      publicFields: policy.publicFields(schema),
      reads: [model],
      schema: lightSchema(schema) as unknown as Schema,
      generated: true,
    });
  }
  return views;
};

/** The views a backend serves: the generated ones, with the declared ones over them. */
export const makeViews = (models: Record<string, Schema>, declared: ViewDefinition[], policy: Policy): Map<string, ViewDefinition> => {
  const views = defaultViews(models, policy);
  for (const view of declared) views.set(view.name, view);
  return views;
};

const MAX_LIMIT = 100;

const readableFields = (view: ViewDefinition, anonymous: boolean): string[] => {
  const schema = view.schema ?? {};
  if (anonymous && view.publicFields !== null) return view.publicFields;
  const fields: string[] = [];
  for (const [field, definition] of Object.entries(schema)) {
    if (field.startsWith("$") || (definition as { protected?: unknown })?.protected === true) continue;
    fields.push(field);
  }
  for (const field of ["id", "created", "updated"]) if (!fields.includes(field)) fields.unshift(field);
  return fields;
};

const authAllows = (view: ViewDefinition, user: User | null): boolean => {
  if (view.auth === "public") return true;
  if (user === null) return false;
  if (view.auth === "admin") return user.admin === true;
  return true;
};

const requireAuth = (view: ViewDefinition, user: User | null): void => {
  if (authAllows(view, user)) return;
  throw new HttpError(user === null ? 401 : 403, `view "${view.name}" needs ${view.auth === "admin" ? "an admin" : "a session"}`);
};

/** Run a view for `user` and answer its JSON text. */
export const runView = (db: SqlDatabase, view: ViewDefinition, query: URLSearchParams, user: User | null): string => {
  requireAuth(view, user);
  let sql = view.sql.replaceAll(":auth.id", ":authId").replaceAll(":auth.role", ":authRole");
  const params: Record<string, unknown> = {};
  if (sql.includes(":authId")) params["authId"] = user?.id ?? null;
  if (sql.includes(":authRole")) params["authRole"] = user?.role ?? null;
  for (const [name, definition] of Object.entries(view.params)) {
    if (!sql.includes(`:${name}`)) continue;
    const raw = query.get(name);
    if (raw === null || raw === "") {
      if (definition["required"] === true) throw new HttpError(400, `"${name}" is required`);
      params[name] = null;
      continue;
    }
    try {
      params[name] = coerceParam(definition, raw);
    } catch (error) {
      throw new HttpError(400, `"${name}": ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  if (view.generated) {
    const where: Record<string, unknown> = {};
    if (query.has("_where")) {
      let parsed: unknown;
      try {
        parsed = JSON.parse(query.get("_where") ?? "{}");
      } catch {
        throw new HttpError(400, "_where is not JSON");
      }
      if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) throw new HttpError(400, "_where must be an object");
      Object.assign(where, parsed);
    }
    const limitValue = query.get("_limit");
    const offsetValue = query.get("_offset");
    const limit = limitValue === null ? undefined : Number(limitValue);
    const offset = offsetValue === null ? undefined : Number(offsetValue);
    if (limit !== undefined && (!Number.isInteger(limit) || limit < 0)) throw new HttpError(400, "_limit must be a non-negative integer");
    if (offset !== undefined && (!Number.isInteger(offset) || offset < 0)) throw new HttpError(400, "_offset must be a non-negative integer");
    const schema = view.schema as ModelSchema;
    const fields = readableFields(view, user === null);
    const allowed = new Set(fields);
    for (const field of Object.keys(where)) if (!allowed.has(field)) throw new HttpError(400, `unknown filter column: ${field}`);
    const order = parseOrder(query.get("_order") ?? undefined);
    for (const part of order) if (!allowed.has(part.field)) throw new HttpError(400, `unknown order column: ${part.field}`);
    if (view.ownerField !== null && user === null) throw new HttpError(401, `view "${view.name}" needs a session`);
    if (view.ownerField !== null && user !== null && user.admin !== true) where[view.ownerField] = user.id;
    const capped = user?.admin === true ? limit : Math.min(limit ?? MAX_LIMIT, MAX_LIMIT);
    const arrays = arrayFieldsOf(schema);
    const options: SqlQueryOptions = { where, order, limit: capped, offset, fields, arrays };
    const countQuery = buildCountSQL(view.name, { where: where as WhereClause, arrays });
    if (query.get("_count") === "1") return JSON.stringify({ count: Number(db.prepare(countQuery.sql).get(countQuery.params)?.["count"] ?? 0) });
    const select = buildSelectSQL(view.name, options);
    const rows = db.prepare(select.sql).json(select.params);
    if (query.get("_total") === "1") return JSON.stringify({ rows: JSON.parse(rows), total: Number(db.prepare(countQuery.sql).get(countQuery.params)?.["count"] ?? 0) });
    return rows;
  }
  if (view.ownerField !== null) {
    if (user === null) throw new HttpError(401, `view "${view.name}" needs a session`);
    if (user.admin !== true) {
      sql = `SELECT * FROM (${sql}) WHERE ${quoteIdent(view.ownerField)} = :ownerId`;
      params["ownerId"] = user.id;
    }
  }
  return db.prepare(sql).json(params);
};

export default { defineView, defaultViews, makeViews, runView };
