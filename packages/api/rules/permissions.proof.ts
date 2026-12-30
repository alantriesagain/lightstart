/** @file What `check` promises, for every schema, operation and caller. */

import { given, same, theorem } from "@lightstart/prove";
import { check, permissionFor, publicFields } from "./permissions.ts";
import type { Caller, Operation, Permissions } from "./permissions.ts";

type Rules = Permissions | undefined;

const isAdmin = (caller: Caller): boolean => caller?.admin === true;
const ownerField = (rules: Rules): string => rules?.ownerField ?? "owner";

theorem("an anonymous caller needs a public operation",
  (rules: Rules, operation: Operation) => check(rules, operation, null).allowed === (permissionFor(rules, operation) === "public"));

theorem("an anonymous caller reads the fields listed as public, or every field when none are listed", (rules: Rules) => {
  const answer = check(rules, "read", null);
  given(answer.allowed);
  return same(answer.fields, publicFields(rules));
});

theorem("auth lets in everyone signed in, without limits", (rules: Rules, operation: Operation, caller: Caller) => {
  given(permissionFor(rules, operation) === "auth");
  const answer = check(rules, operation, caller);
  return answer.allowed === (caller !== null) && answer.scope === null;
});

theorem("a model without permissions is auth for everything", (operation: Operation) => permissionFor(undefined, operation) === "auth");

theorem("none refuses everyone but an admin", (rules: Rules, operation: Operation, caller: Caller) => {
  given(permissionFor(rules, operation) === "none" && !isAdmin(caller));
  return !check(rules, operation, caller).allowed;
});

theorem("an owner reaches only their own rows", (rules: Rules, operation: Operation, caller: Caller) => {
  given(caller !== null && !isAdmin(caller));
  given(permissionFor(rules, operation) === "owner" && operation !== "create");
  return same(check(rules, operation, caller).scope, { [ownerField(rules)]: caller.id });
});

theorem("an owner signs what they create", (rules: Rules, caller: Caller) => {
  given(caller !== null && !isAdmin(caller));
  given(permissionFor(rules, "create") === "owner");
  return same(check(rules, "create", caller).stamp, { [ownerField(rules)]: caller.id });
});

theorem("an admin is never limited", (rules: Rules, operation: Operation, caller: Caller) => {
  given(isAdmin(caller));
  const answer = check(rules, operation, caller);
  return answer.allowed && answer.scope === null;
});

theorem("a refusal carries nothing", (rules: Rules, operation: Operation, caller: Caller) => {
  const answer = check(rules, operation, caller);
  given(!answer.allowed);
  return answer.scope === null && answer.stamp === null && answer.fields === null;
});
