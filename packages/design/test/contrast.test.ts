/**
 * @file The colour maths: known contrast pairs, parsing of the forms Chromium returns, oklch to
 * sRGB, alpha compositing and the large-text threshold.
 */
import { done, eq, ok } from "@lightstart/test/assert.ts";
import { composite, contrastRatio, fromOklch, parseColor, readable, relativeLuminance, toHex, toOklch } from "../contrast.ts";

const near = (value: number, expected: number, tolerance: number): boolean => Math.abs(value - expected) <= tolerance;

eq("black on white is 21:1", contrastRatio("rgb(0, 0, 0)", "rgb(255, 255, 255)").toFixed(2), "21.00");
ok("#777 on white is about 4.48:1", near(contrastRatio("#777", "#fff"), 4.48, 0.01));
ok("white on black is the same as black on white", near(contrastRatio("#fff", "#000"), 21, 0.0001));
ok("the text threshold is 4.5:1, or 3:1 when large", readable(4.5) && !readable(4.49) && readable(3, { large: true }) && !readable(2.99, { large: true }));

const white = parseColor("rgb(255, 255, 255)");
const black = parseColor("rgba(0, 0, 0, 1)");
ok("rgb and rgba parse", white !== null && black !== null);
ok("relative luminance of white is 1", near(relativeLuminance("rgb(255, 255, 255)"), 1, 0.0001));
ok("relative luminance of black is 0", near(relativeLuminance("rgb(0, 0, 0)"), 0, 0.0001));

const red = parseColor("color(srgb 1 0 0)");
ok("color(srgb) parses", red !== null);
if (red) eq("color(srgb 1 0 0) is red", `${Math.round(red.r)},${Math.round(red.g)},${Math.round(red.b)}`, "255,0,0");

const oklchRed = parseColor("oklch(0.62796 0.25768 29.2339)");
ok("oklch parses", oklchRed !== null);
if (oklchRed) {
  ok("oklch red is sRGB red", near(oklchRed.r, 255, 2) && near(oklchRed.g, 0, 2) && near(oklchRed.b, 0, 2));
}
const oklabRed = parseColor("oklab(0.62796 0.22486 0.12585)");
if (oklabRed) ok("oklab red is sRGB red", near(oklabRed.r, 255, 2) && near(oklabRed.g, 0, 2) && near(oklabRed.b, 0, 2));
const labWhite = parseColor("lab(100 0 0)");
if (labWhite) ok("lab white is sRGB white", near(labWhite.r, 255, 1) && near(labWhite.g, 255, 1) && near(labWhite.b, 255, 1));

const half = composite("rgba(0, 0, 0, 0.5)", "rgb(255, 255, 255)");
eq("half black over white is mid grey", `${Math.round(half.r)},${Math.round(half.g)},${Math.round(half.b)},${half.a}`, "128,128,128,1");
const opaque = composite("rgb(10, 20, 30)", "rgb(200, 200, 200)");
eq("an opaque top hides what is behind", `${opaque.r},${opaque.g},${opaque.b}`, "10,20,30");
ok("an unreadable colour parses to null", parseColor("not a colour") === null);

const roundTrips = ["#000000", "#ffffff", "#264653", "#e76f51", "#1d4ed8", "#808080"];
for (const hex of roundTrips) {
  const original = parseColor(hex);
  const back = fromOklch(toOklch(hex));
  ok(`${hex} survives hex → oklch → hex`, original !== null && near(back.r, original.r, 1) && near(back.g, original.g, 1) && near(back.b, original.b, 1));
}
const oklch = toOklch("#264653");
ok("toOklch reads a hue in degrees", oklch.h >= 0 && oklch.h < 360 && oklch.c > 0);
eq("toHex writes the parsed hex", toHex("#264653"), "#264653");

done();
