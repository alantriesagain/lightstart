/** @type {import("../../types.ts").Rule[]} */
export default [
  {
    id: "base/untranslated",
    extends: "untranslated",
    level: "error",
    min: 3,
    message: "Translation file field is the source text: a stub nobody has translated yet.",
  },
];
