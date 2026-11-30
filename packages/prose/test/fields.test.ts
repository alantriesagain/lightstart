/** @file Which fields of a record are prose. */

import { done, eq } from "@lightstart/test/assert.ts";
import { proseFieldsOf } from "../fields.js";

type SchemaSource = Record<string, { $prose?: string[]; $localized?: string[] } | undefined>;
const schemaOf = (schema: SchemaSource): SchemaSource => schema;
const schema = schemaOf({
  place: { $prose: ["summary", "description"], $localized: ["name", "summary"] },
  event: { $localized: ["name", "excerpt", "price"] },
  review: {},
});
eq("$prose wins", proseFieldsOf("place", { schema }).join("|"), "summary|description");
eq("$localized loses its names and gains body", proseFieldsOf("event", { schema }).join("|"), "excerpt|price|body");
eq("the config names a directory with no model", proseFieldsOf("notification", { schema, config: { fields: { notification: ["body"] } } }).join("|"), "body");
eq("content.localized is the last source", proseFieldsOf("notification", { schema, localized: { notification: ["title", "body"] } }).join("|"), "body");
eq("a model with neither has no prose fields", proseFieldsOf("review", { schema }).join("|"), "");
done();
