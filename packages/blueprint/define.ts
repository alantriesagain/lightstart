/**
 * @file The identity functions a blueprint's files call: `defineBlueprint`, `part` and
 * `defineSource` exist for types and change nothing at run time.
 */
import type { BlueprintConfig, PartInput, Source } from "./types.ts";

/** Declare the blueprint's config in `blueprints/blueprint.ts`, keeping its type. */
export const defineBlueprint = (config: BlueprintConfig): BlueprintConfig => config;

/** Declare one part in a file under `blueprints/model/`, keeping its type. */
export const part = (input: PartInput): PartInput => input;

/** Declare one source module under `blueprints/sources/`, keeping its type. */
export const defineSource = (source: Source): Source => source;
