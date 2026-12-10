/**
 * @file The palette's raised surface: it starts at the code block's background and follows the
 * terminal's own background, a tint toward white on a dark one and toward black on a light one.
 */
import { Palette, mixHex } from "../palette.ts";
import { done, eq, ok } from "@lightstart/test/assert.ts";

const p = new Palette();
eq("the surface starts at codeBg", p.surface, p.codeBg);

ok("a dark background is dark", !p.setBackground("#101010"));
eq("a dark surface is tinted toward white", p.surface, mixHex("#ffffff", "#101010", 0.12));

ok("a light background is light", p.setBackground("#f0f0f0"));
eq("a light surface is tinted toward black", p.surface, mixHex("#000000", "#f0f0f0", 0.1));

const before = p.surface;
eq("an empty background answers no and leaves the surface", String(p.setBackground("")), "false");
eq("and the surface is unchanged", p.surface, before);

done();
