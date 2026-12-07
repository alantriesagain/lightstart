// node-only
/**
 * @file The palette mapping: the canvas and text in both schemes, derivation without a neutral,
 * the primary's adjustment, the accent's hue rule, the one-hue warning, muted's floor, k-means on
 * fixture pixels, and the network sources parsed through a fake fetch.
 */
import { done, eq, ok } from "@lightstart/test/assert.ts";
import { contrastRatio, toOklch } from "../contrast.ts";
import { colorsFromImage, huemintPalettes, kmeansColors, lospecPalette, mapPalette, themeFragment } from "../palette.ts";
import type { FetchLike, FetchResponse } from "../palette.ts";

const sample = ["#264653", "#2a9d8f", "#e9c46a", "#f4a261", "#e76f51"];

const light = mapPalette(sample, { scheme: "light" });
const dark = mapPalette(sample, { scheme: "dark" });

ok("a light canvas is light, so dark text can reach the floor", light.text.color.contrast >= 7);
ok("a light canvas with only a dark neutral derives one", light.canvas.background.source === "derived");
ok("a dark canvas keeps the palette's dark neutral", dark.canvas.background.source === "palette" && dark.canvas.background.hex === "#264653");
ok("dark text reaches 7:1", dark.text.color.contrast >= 7);
ok("dark secondary reaches 7:1", dark.text.secondary.contrast >= 7);
ok("muted stays at or above 4.5:1", dark.text.muted.contrast >= 4.49);
ok("the primary is readable as a button", contrastRatio(light.color.primary.hex, light.onPrimary === "white" ? "#ffffff" : "#000000") >= 4.5);
ok("the primary reaches 3:1 against the canvas", light.color.primary.contrast >= 3);
ok("the surface moves toward the text", light.color.surface.contrast > 1);
ok("the border reaches 1.6:1", light.border.color.contrast >= 1.59);

const derived = mapPalette(["#ff0000", "#00ff00"], { scheme: "light" });
ok("a palette without a neutral derives the canvas", derived.canvas.background.source === "derived");
ok("a palette without a neutral derives the text", derived.text.color.source === "derived");

const adjusted = mapPalette(["#f0f0f0", "#ffff00"], { scheme: "light" });
ok("a primary that misses the floor is adjusted", adjusted.color.primary.source === "adjusted" && adjusted.color.primary.from === "#ffff00");
ok("the adjustment is reported", adjusted.warnings.some((warning) => warning.startsWith("primary adjusted from")));

const twoHues = mapPalette(["#ffffff", "#1d4ed8", "#b45309"], { scheme: "light" });
ok("a second hue becomes the accent", twoHues.color.accent !== null && twoHues.color.accent.index !== twoHues.color.primary.index);
if (twoHues.color.accent) {
  const primary = toOklch(twoHues.color.primary.hex);
  const accent = toOklch(twoHues.color.accent.hex);
  const distance = Math.abs(primary.h - accent.h);
  ok("the accent sits at least 40° from the primary", Math.min(distance, 360 - distance) >= 40);
}

const oneHue = mapPalette(["#ffffff", "#1d4ed8", "#2563eb"], { scheme: "light" });
ok("no other hue leaves the accent absent", oneHue.color.accent === null);
ok("the absent accent is reported", oneHue.warnings.some((warning) => warning.startsWith("no accent")));

const family = mapPalette(["#0a1a2a", "#102a44", "#1a3a5c", "#26425e"], { scheme: "light" });
ok("a one-hue-family palette is warned about", family.warnings.some((warning) => warning.startsWith("one hue family")));

for (const scheme of ["light", "dark"] as const) {
  for (const palette of [sample, ["#ffffff", "#1d4ed8", "#b45309"], ["#101010", "#f0f0f0", "#e4572e"]]) {
    const mapped = mapPalette(palette, { scheme });
    ok(`muted never drops below 4.5:1 (${scheme})`, mapped.text.muted.contrast >= 4.49);
  }
}

const fragment = themeFragment(light);
ok("the fragment has the theme's keys", fragment.includes("canvas: { background:") && fragment.includes("text: { color:") && fragment.includes("border: { color:"));
ok("a dark fragment goes under the dark key", themeFragment(dark).startsWith("dark: {"));

const closeGreys: { r: number; g: number; b: number; a: number }[] = [];
for (let i = 0; i < 4; i++) {
  closeGreys.push({ r: 128, g: 128, b: 128, a: 1 });
  closeGreys.push({ r: 132, g: 132, b: 132, a: 1 });
}
eq("near-duplicate clusters merge", String(kmeansColors(closeGreys, 2).length), "1");

const mixed = [
  ...Array.from({ length: 10 }, () => ({ r: 0, g: 0, b: 0, a: 1 })),
  ...Array.from({ length: 8 }, () => ({ r: 255, g: 255, b: 255, a: 1 })),
  ...Array.from({ length: 4 }, () => ({ r: 255, g: 0, b: 0, a: 1 })),
];
const sampled = kmeansColors(mixed, 6);
eq("k-means finds the fixture's colours", sampled.join(","), "#000000,#ffffff,#ff0000");
eq("a few pixels answer no more clusters than colours", String(kmeansColors([{ r: 0, g: 0, b: 0, a: 1 }], 6).length), "1");

const response = (body: unknown, ok_ = true, status = 200): FetchResponse => ({
  ok: ok_,
  status,
  json: async () => body,
  text: async () => JSON.stringify(body),
});

const fake = (body: unknown): FetchLike => async () => response(body);
const fails = async (fn: () => Promise<unknown>, contains: string): Promise<boolean> => {
  try {
    await fn();
    return false;
  } catch (error) {
    return error instanceof Error && error.message.includes(contains);
  }
};

const lospec = await lospecPalette("sweetie-16", fake({ name: "Sweetie 16", author: "someone", colors: ["1a1c2c", "5d275d"] }));
eq("a Lospec palette keeps its name", lospec.name, "Sweetie 16");
eq("Lospec colours gain a hash", lospec.colors.join(","), "#1a1c2c,#5d275d");
ok("a bad Lospec shape fails", await fails(() => lospecPalette("nope", fake({})), "unexpected shape"));
ok("a Lospec HTTP error fails", await fails(() => lospecPalette("nope", async () => response({}, false, 404)), "404"));

const huemint = await huemintPalettes(fake({ results: [{ palette: ["#112233", "#445566", "#778899"], score: -1 }] }));
eq("Huemint answers one candidate per result", String(huemint.length), "1");
eq("Huemint colours are normalised", huemint[0]?.colors.join(","), "#112233,#445566,#778899");
ok("a bad Huemint shape fails", await fails(() => huemintPalettes(fake({})), "unexpected shape"));

let seeded: unknown = null;
const capture: FetchLike = async (_url, init) => {
  seeded = init?.body ? JSON.parse(init.body) : null;
  return response({ results: [{ palette: ["#aabbcc", "#445566", "#778899"] }] });
};
await huemintPalettes(capture, { seed: "#AABBCC" });
const body = seeded as { palette?: string[] } | null;
eq("the seed locks colour 0, the background", body?.palette?.[0] ?? "", "#aabbcc");

ok("a missing image fails clearly", await fails(() => colorsFromImage("/tmp", "/definitely/not/here.png"), "cannot read image"));

const paleAccent = mapPalette(["#264653", "#2a9d8f", "#e9c46a", "#f4a261", "#e76f51"], { scheme: "light" });
ok("an accent under 3:1 is adjusted, not dropped", paleAccent.color.accent !== null && paleAccent.color.accent.source === "adjusted");
ok("the adjusted accent reaches 3:1", (paleAccent.color.accent?.contrast ?? 0) >= 3);
const allNeutral = mapPalette(["#f4edcd", "#e8e4d8", "#2b2b2b"], { scheme: "light" });
ok("a palette with no strong colour says so", allNeutral.warnings.some((warning) => warning.startsWith("no strong colour")));

const weakInk = mapPalette(["#fdfcf3", "#5a5744", "#33266e", "#7bc9be"], { scheme: "light" });
ok("main text reaches 12:1 when the palette's grey only reaches 7", weakInk.text.color.contrast >= 12);
ok("secondary text differs from the main text", weakInk.text.secondary.hex !== weakInk.text.color.hex);

done();
