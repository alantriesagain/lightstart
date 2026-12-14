# @lightstart/light/types

`T`: the descriptors a component's `props`, a controller's state and a model's fields are declared with. A descriptor carries its type, whether it reads an attribute, its default, whether a model persists it, and a `validate` method; the shorthand a `props` block allows (`count: 0`, `items: []`) reads a descriptor off the default. `parse` coerces what an attribute, an input or a stored row holds into the declared type.

An attribute with no value on a string prop (`<lc-search query="">`) parses to the empty string, not `null`. The attribute text `"null"` and `"undefined"` still parse to `null` and `undefined`: they are how a caller spells an absent value for a string, and a test has pinned that since the first release.

On a view, an attribute with no value on any other type but a boolean (`<x count="">`) means the prop is not set: it takes its default, whether the attribute was written in the markup or emptied later. A boolean's empty attribute is `true`, as in HTML.

## Exports

- `T` (default): the factories below
- `parse`, `parsers`: the coercion per type, which a host extends (`parsers.money = ...`)
- `normalizeProperty`, `normalizeProperties`, `isDescriptor`: the shorthand
- `isReactive`, `cloneDefault`: a plain `reactive: false` field, and a field's starting value
- `validateType`: a whole object against a schema

## The `T.*` surface

| | |
|---|---|
| Primitives | `T.any`, `T.string`, `T.number`, `T.boolean`, `T.date`, `T.datetime`, `T.array`, `T.object` |
| Composites | `T.union({ types: [...] })`, `T.function` |
| Relationships | `T.one`, `T.many`, `T.belongs`, `T.belongs_many`, each `(targetModel, foreignKey?, options?)` |
| Registered extensions | `T.timestamp`, `T.file`, `T.files`, added through `registerTypes` like any other |
| Helpers | `T.createType(type, options)`, `T.parse`, `T.validateType`, `T.registerTypes` |

A relationship coerces an object value to its id on validation, so `{ id: "user_123" }` stores
as `"user_123"`. `belongs` and `one` hold one key; `many` and `belongs_many` hold an array.

Options every type takes: `defaultValue` (used when the input is `undefined`, `null` or `""`), `required` (rejects those same three), `nullable` (keeps `null` as the value and lets it pass validation), and `customValidator`, a function returning `null` on success or `[errorCode, details]` on failure. With `nullable: true`, `required` still rejects `undefined` and `""` but accepts `null`, and `defaultValue` fills `undefined` and `""` but not `null`. Per type: `format` on a string (`"email"` is the
one built-in name; a RegExp or a predicate function also works), `min`/`max` on a number, date
or datetime, `props` on an object (a schema for its own fields), and `itemType` on an
array (a schema each entry is coerced through). A primitive factory's type keeps the `required`,
`nullable` and `defaultValue` it was given, which a model's row type reads.

## Validating

`typeDefinition.validate(value)` checks one value and answers
`{ valid, value, error, details }`, where `value` is the coerced result and `error` is a short
code (`"required"`, `"minimum"`, `"invalid"`). A component's property setter uses this one.

```js
T.number({ min: 18 }).validate(10);   // { valid: false, value: 10, error: "minimum", details: null }
```

`T.validateType(object, { schema, row, operation, undefinedProps, validateVirtual })` checks a
whole object against a `Record<string, TypeDefinition>` and answers the tuple
`[errors, validatedObject]`: `errors` is `null` on success, otherwise a field → code map, and
`validatedObject` is `null` on failure and otherwise a new object (the input is never written to). `row` carries the pre-edit state and `operation`
(`"add"`, `"edit"`) reaches a `customValidator` through its context argument. A
`T.timestamp()` field is stamped by `validateType` itself: `update: true` stamps it on every
call, and a `"create"` operation fills it when empty (`create: false` turns that off); a
`customValidator` on the field replaces the stamping;
`undefinedProps: false` validates only the keys the object actually carries, which is what a
partial edit wants. The model's store calls this on every write, and a rejection is the
`ValidationError` that carries `.errors` (`model/README.md`).

## Extending

`T.registerTypes({ types: { name: (options) => TypeDefinition } })` adds a factory to `T`.
This is not a side door: `timestamp`, `file` and `files` ship registered through it, so a new
type is written the same way they are.

## JSON Schema (opt-in)

`@lightstart/light/types/json-schema` turns a JSON Schema into a `T` descriptor that checks a
value **strictly**, which is what a caller needs when it receives a schema it must enforce
itself (a WebMCP tool's input, for example) and cannot rely on the producer to check it.
It is a separate module: `T` is unchanged, and a project that never imports it pays nothing.

- `fromJsonSchema(schema)` answers `{ type }` (a descriptor built with `T`'s own factories) or
  `{ problem }` when the schema cannot be honoured.
- `checkJson(schema, value)` converts and validates in one step, answering
  `{ ok: true, value }` or `{ ok: false, problem }`.
- `toJsonSchema(descriptor)` turns a `T` descriptor back into a JSON Schema `fromJsonSchema`
  reads to the same rules; a plain fields record (`{ text: T.string({ required: true }) }`)
  becomes an object schema with `additionalProperties: false`. A descriptor `fromJsonSchema`
  built converts back to the schema it came from.
- `type.validate(value)` answers `{ valid, value, error, details }` as any `T` descriptor does.
  On failure `details` names the path and the rule in plain words (`"text: required"`,
  `"items[2]: must be at most 10"`, `"extra key: foo"`).

Strictness: unlike `T`'s own validation, nothing is coerced (`"5"` is not a number, `"yes"` is
not a boolean), no `default` is written into the input, and the input object is never mutated;
the validated `value` equals the input. It honours `type` (including a list and `"null"`),
`enum`, `const`, `minLength`/`maxLength`, `minimum`/`maximum`/`exclusiveMinimum`/
`exclusiveMaximum`, `multipleOf`, `pattern`, `properties` with `required`,
`additionalProperties`, `items`, `minItems`/`maxItems`, `anyOf`/`oneOf`/`allOf`, and applies
`T`'s `required`, `nullable`, `min`/`max`, `props` and `itemType` where they fit. Descriptive
keywords (`title`, `description`, `default`, `examples`, `$schema`, `$id`, `$comment`, and
`format`, which is **not** enforced) are accepted and ignored.

Anything it cannot enforce makes `fromJsonSchema` answer a `problem` rather than check
partially: `$ref`, `if`/`then`/`else`, `patternProperties`, `dependentRequired`, tuple `items`
and every other unlisted keyword are refused, with the keyword and path (`"unsupported
keyword $ref at $"`). A `pattern` that does not compile is refused too.

`toJsonSchema` refuses what JSON Schema cannot say, answering `{ problem }` rather than a
looser schema: a hand-written `customValidator`, a relationship, a `date`/`datetime`, a
`timestamp`, a file, and a type it does not know. A descriptor `fromJsonSchema` made
remembers its source, so it converts back unchanged.

Observation for maintainers: core `T` does not validate an object's `props` or an array's
`itemType` entries itself; this module validates both recursively in its own descriptor, and
leaves core as it is.
