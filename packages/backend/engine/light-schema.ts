/**
 * @file The model schemas light's store accepts: each field descriptor and
 * the directives light's `ModelSchemaDirectives` declares. The backend's own
 * directives (`$permissions`, `$serverPolicy`) stay on the backend's schemas
 * and are stripped before a schema crosses into light, whose field type would
 * take them for descriptors.
 */

const DIRECTIVES = new Set(["$hooks", "$store", "$shadow", "$extension", "$heavy", "$indexes"]);

/** A schema with only the directives light's store reads. */
export const lightSchema = (schema: Record<string, unknown>): Record<string, unknown> =>
  Object.fromEntries(Object.entries(schema).filter(([key]) => !key.startsWith("$") || DIRECTIVES.has(key)));

/** Every model's schema, light-shaped. */
export const lightModels = (models: Record<string, Record<string, unknown>>): Record<string, Record<string, unknown>> =>
  Object.fromEntries(Object.entries(models).map(([name, schema]) => [name, lightSchema(schema)]));

export default { lightModels, lightSchema };
