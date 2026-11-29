/**
 * @file The policy over a schema: levels with a missing block meaning none,
 * owners scoped and stamped, public fields, an admin passing, and a declared
 * `$serverPolicy` found by name.
 */

import { done, eq, eqn, ok } from "@lightstart/test/assert.ts";

import { backendPolicy } from "../engine/policy.ts";
import { lightSchema } from "../engine/light-schema.ts";

import type { Schema, ServerPolicy } from "../index.ts";

const schema = (value: Record<string, unknown>): Schema => value as unknown as Schema;

const main = (): void => {
  const policies: Record<string, ServerPolicy> = { gate: { beforeCreate: () => ({ ok: true }) } };
  const policy = backendPolicy(policies);

  const bare = schema({ title: { $type: "string" } });
  eq("a model with no block has no level", policy.level(bare, "read"), "none");
  eq("and no owner", policy.ownerField(bare) ?? "", "owner");

  const owned = schema({ owner: { $type: "string" }, $permissions: { read: "owner", create: "owner", write: "owner", ownerField: "owner" } });
  eq("a declared level is kept", policy.level(owned, "read"), "owner");
  eq("an owner read is scoped to the caller", JSON.stringify(policy.check(owned, "read", { id: "alice" })), JSON.stringify({ allowed: true, filterByOwner: true, ownerField: "owner" }));
  eqn("an anonymous owner read is refused", Number(policy.check(owned, "read", null).allowed), 0);
  eq("create stamps the caller", JSON.stringify(policy.stampOwner(owned, { title: "x" }, { id: "alice" })), JSON.stringify({ title: "x", owner: "alice" }));
  eq("edit cannot move the owner", JSON.stringify(policy.lockOwner(owned, { owner: "bob", title: "y" }, { id: "alice" })), JSON.stringify({ title: "y" }));
  eq("an admin may move it", JSON.stringify(policy.lockOwner(owned, { owner: "bob", title: "y" }, { id: "root", admin: true })), JSON.stringify({ owner: "bob", title: "y" }));

  const shared = schema({ title: { $type: "string" }, $permissions: { read: "public", public: ["id", "title"] } });
  eqn("a public read is open", Number(policy.check(shared, "read", null).allowed), 1);
  eq("with its public fields", JSON.stringify(policy.publicFields(shared)), JSON.stringify(["id", "title"]));

  const gated = schema({ title: { $type: "string" }, $serverPolicy: "gate" });
  ok("a declared server policy is found", policy.serverHooks(gated) === policies["gate"]);
  ok("an undeclared one is null", policy.serverHooks(bare) === null);

  eq("the light schema keeps indexes and drops permissions", JSON.stringify(lightSchema({ title: { $type: "string" }, $permissions: { read: "public" }, $indexes: [{ fields: ["title"] }], $store: "main" })), JSON.stringify({ title: { $type: "string" }, $indexes: [{ fields: ["title"] }], $store: "main" }));

  done();
};

main();
