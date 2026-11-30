import dashes from "./dashes.js";
import framing from "./framing.js";
import words from "./words.js";
import translations from "./translations.js";
import voice from "./voice.js";

/** The rules every project starts from. @type {import("../../types.ts").Style} */
const style = { name: "base", rules: [...dashes, ...framing, ...words, ...translations], voice };
export default style;
