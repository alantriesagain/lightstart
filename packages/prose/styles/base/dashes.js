/** @type {import("../../types.ts").Rule[]} */
const rules = [
  {
    id: "base/em-dash",
    extends: "existence",
    level: "error",
    nonword: true,
    tokens: ["—"],
    message: "Em dash. Use a comma, a period, a colon or parentheses.",
    examples: { flag: ["One room—narrow and loud."], pass: ["One room, narrow and loud."] },
  },
  {
    id: "base/en-dash-as-dash",
    extends: "existence",
    level: "error",
    nonword: true,
    tokens: ["(?<!\\d)–|–(?!\\d)"],
    message: "En dash used as a dash. Use a comma or a colon; keep the en dash for a range of numbers.",
    examples: { flag: ["The beach – four kilometres of sand."], pass: ["Posto 4–6 is the busiest stretch."] },
  },
  {
    id: "base/spaced-hyphen",
    extends: "existence",
    level: "error",
    nonword: true,
    tokens: ["\\s-{1,3}\\s", "\\s-{2,}"],
    message: "A spaced hyphen is a dash in disguise. Use a comma or a colon.",
    examples: { flag: ["Cash only - no cards."], pass: ["Cash only, no cards.", "A hang-gliding launch."] },
  },
];
export default rules;
