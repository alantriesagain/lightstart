// node-only
/**
 * @file Data views: one per parent with entity children, relations merged from `ref` fields with
 * crow's-foot ends, outside entities as compact tables, non-overlapping boxes and table SVGs.
 */
import { done, eq, ok } from "@lightstart/test/assert.ts";
import { dataViewId, dataViews, layoutData, renderDataSvg } from "../data.ts";
import type { DataRelation } from "../data.ts";
import { mergeParts } from "../merge.ts";

const { blueprint } = mergeParts(
  { title: "Data" },
  [
    {
      origin: { file: "model.ts" },
      part: {
        nodes: {
          s: { kind: "system", name: "System", summary: "The system" },
          g: { kind: "group", parent: "s", name: "Shop data", summary: "Entities of the shop" },
          a: {
            kind: "entity",
            parent: "g",
            name: "Author",
            summary: "Writes books",
            fields: [
              { name: "id", type: "string", key: "pk" },
              { name: "bRef", type: "→ b", key: "fk", ref: "b", cardinality: "1" },
            ],
          },
          b: {
            kind: "entity",
            parent: "g",
            name: "Book",
            summary: "A title in the catalogue",
            fields: [
              { name: "id", type: "string", key: "pk" },
              { name: "aRef", type: "→ a", key: "fk", ref: "a", cardinality: "1" },
            ],
          },
          c: {
            kind: "entity",
            parent: "g",
            name: "Edition",
            summary: "A printed run of a book",
            fields: [
              { name: "id", type: "string", key: "pk" },
              { name: "authors", type: "→ a[]", ref: "a", cardinality: "*" },
            ],
          },
          d: {
            kind: "entity",
            parent: "g",
            name: "Stock item",
            summary: "A copy on a shelf",
            fields: [
              { name: "id", type: "string", key: "pk" },
              { name: "author", type: "→ a?", ref: "a", cardinality: "0..1" },
              { name: "warehouseRef", type: "→ x", key: "fk", ref: "x", cardinality: "1" },
            ],
          },
          x: { kind: "entity", name: "Warehouse", summary: "A warehouse outside the shop group" },
        },
      },
    },
  ],
  {},
);

eq("dataViewId names the root and owner views", JSON.stringify([dataViewId(), dataViewId("g")]), '["data","data.g"]');
eq("dataViews lists the root and group data views", JSON.stringify(dataViews(blueprint)), JSON.stringify(["data", "data.g"]));
eq("layoutData answers null for a node with no entity children", String(await layoutData(blueprint, "s")), "null");

const layout = (await layoutData(blueprint, "g"))!;
ok("a group with entities has a data layout", layout !== null);
eq("the wide tables are the group's entities", JSON.stringify(layout.tables.filter((table) => !table.outside).map((table) => table.id)), JSON.stringify(["a", "b", "c", "d"]));
eq("an outside entity becomes a compact outside table", JSON.stringify(layout.tables.filter((table) => table.outside).map((table) => table.id)), JSON.stringify(["x"]));

const relationOf = (left: string, right: string): DataRelation[] =>
  layout.relations.filter((relation) => (relation.from === left && relation.to === right) || (relation.from === right && relation.to === left));
const pair = relationOf("a", "b");
eq("a pair referencing each other merges into one relation", String(pair.length), "1");
ok("the merged pair has both ends set", pair[0] !== undefined && pair[0].fromEnd !== "none" && pair[0].toEnd !== "none");
ok("the merged relation names both fields", (pair[0]?.label ?? "").includes("bRef") && (pair[0]?.label ?? "").includes("aRef"));
eq("a fk ref of cardinality 1 maps one end to one", JSON.stringify([pair[0]?.fromEnd, pair[0]?.toEnd]), JSON.stringify(["one", "one"]));
eq("a many ref maps its end to many", JSON.stringify([relationOf("a", "c")[0]?.fromEnd, relationOf("a", "c")[0]?.toEnd]), JSON.stringify(["many", "one"]));
eq("a 0..1 ref maps its end to optional", JSON.stringify([relationOf("a", "d")[0]?.fromEnd, relationOf("a", "d")[0]?.toEnd]), JSON.stringify(["optional", "one"]));
const ends = new Set(layout.relations.flatMap((relation) => [relation.fromEnd, relation.toEnd]));
ok("relation ends use one, many and optional", ends.has("one") && ends.has("many") && ends.has("optional"));

let overlap = false;
for (let i = 0; i < layout.tables.length; i++) {
  for (let j = i + 1; j < layout.tables.length; j++) {
    const a = layout.tables[i]!.box;
    const b = layout.tables[j]!.box;
    if (a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h) overlap = true;
  }
}
ok("data tables do not overlap", !overlap);

const svg = renderDataSvg(layout, { theme: "light", icon: () => undefined });
const inside = layout.tables.filter((table) => !table.outside);
for (const table of inside) {
  ok(`the data SVG draws a table for ${table.id}`, svg.includes(`class="node table`) && svg.includes(`data-id="${table.id}"`));
}
ok("the data SVG draws the outside entity as a neighbour", svg.includes('data-id="x"') && svg.includes("neighbor"));
eq("the data SVG draws one table per inside entity", String((svg.match(/class="node table/g) ?? []).length), String(inside.length));
const keyed = inside.flatMap((table) => blueprint.nodes[table.id]!.fields.filter((field) => field.key !== undefined));
for (const key of ["pk", "fk"] as const) {
  const expected = keyed.filter((field) => field.key === key).length;
  eq(`the data SVG draws a ${key.toUpperCase()} per keyed ${key} field`, String((svg.match(new RegExp(`class="er-key er-${key}"`, "g")) ?? []).length), String(expected));
}
ok("the data SVG writes PK and FK text", svg.includes(">PK<") && svg.includes(">FK<"));

done();
