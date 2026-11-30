/** @type {import("../../types.ts").Rule[]} */
const rules = [
  {
    id: "base/untranslated",
    extends: "untranslated",
    level: "error",
    min: 3,
    message: "Translation file field is the source text: a stub nobody has translated yet.",
  },
];
export default rules;
