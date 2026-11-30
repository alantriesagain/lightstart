/**
 * @file The rules over a schema: who may read and write a model, from its
 * `$permissions` (the same checks `@lightstart/api` applies, reused here),
 * and which `$serverPolicy` module runs around its generated writes. The
 * engine asks only through this object, so it holds no directive itself.
 */

import { check as apiCheck, readPermissions } from "@lightstart/api/server";
import type { Operation, Permissions } from "@lightstart/api/server";

import type { ModelPermissions, PermissionDecision, Policy, Row, Schema, ServerPolicy } from "../index.ts";

const levelOf = (permissions: ModelPermissions | undefined, operation: string): string => {
  const declared = permissions?.[operation];
  return typeof declared === "string" && declared !== "" ? declared : "none";
};

const permissionsOf = (schema: Schema): Permissions => {
  const raw = readPermissions(schema) as ModelPermissions | undefined;
  const ownerField = raw?.ownerField;
  const publicFields = raw?.public ?? raw?.fields?.public;
  const level = (operation: Operation): Permissions[Operation] => {
    const declared = levelOf(raw, operation);
    if (declared === "self") return "owner";
    return declared as Permissions[Operation];
  };
  return {
    read: level("read"),
    create: level("create"),
    write: level("write"),
    delete: level("delete"),
    ...(typeof ownerField === "string" ? { ownerField } : {}),
    ...(Array.isArray(publicFields) ? { public: publicFields.map(String) } : {}),
  };
};

const ownerFieldName = (schema: Schema): string => {
  const ownerField = readPermissions(schema)?.ownerField;
  return typeof ownerField === "string" && ownerField !== "" ? ownerField : "owner";
};

/**
 * The policy over a backend's `policies` (the `$serverPolicy` modules by
 * name): `level(schema, op)` ("none" when the schema declares none, so nothing
 * is generated for it), `ownerField`, `publicFields`, `check`, `stampOwner`,
 * `lockOwner` and `serverHooks`.
 */
export const backendPolicy = (policies: Record<string, ServerPolicy> = {}): Policy => ({
  level(schema, operation) {
    return levelOf(schema.$permissions, operation);
  },
  ownerField(schema) {
    return ownerFieldName(schema);
  },
  publicFields(schema) {
    const raw = readPermissions(schema) as ModelPermissions | undefined;
    const declared = raw?.public ?? raw?.fields?.public;
    return Array.isArray(declared) ? declared.map(String) : null;
  },
  check(schema, operation, user, row = null): PermissionDecision {
    const permissions = permissionsOf(schema);
    const caller = user === null ? null : { id: user.id, admin: user.admin };
    const decision = apiCheck(permissions, operation as Operation, caller);
    if (!decision.allowed) return { allowed: false };
    const field = ownerFieldName(schema);
    if (row !== null && decision.scope !== null && String(row[field] ?? "") !== user?.id) return { allowed: false };
    return { allowed: true, filterByOwner: decision.scope !== null, ownerField: field };
  },
  stampOwner(schema, data, user): Row {
    if (user === null || levelOf(schema.$permissions, "create") !== "owner") return data;
    const stamped: Row = { ...data };
    stamped[ownerFieldName(schema)] = user.id;
    return stamped;
  },
  lockOwner(schema, data, user): Row {
    if (user?.admin === true || levelOf(schema.$permissions, "write") !== "owner") return data;
    const field = ownerFieldName(schema);
    if (!Object.prototype.hasOwnProperty.call(data, field)) return data;
    const locked: Row = {};
    for (const [key, value] of Object.entries(data)) if (key !== field) locked[key] = value;
    return locked;
  },
  serverHooks(schema): ServerPolicy | null {
    const name = schema.$serverPolicy;
    if (typeof name !== "string" || name === "") return null;
    return policies[name] ?? null;
  },
});

export default { backendPolicy };
