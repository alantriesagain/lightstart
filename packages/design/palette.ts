/**
 * @file Turning colours from outside the model into the theme's colour roles. `mapPalette` works in
 * OKLCH and measures contrast against the canvas; `kmeansColors` finds a palette in pixels; the
 * network sources (Huemint, Lospec) answer the same candidate shape through an injected `fetch`;
 * `themeFragment` prints the object literal to paste into `defineApp({ theme })`.
 */
import { readFileSync } from "node:fs";
import { extname } from "node:path";
import { contrastRatio, fromOklch, parseColor, toHex, toOklch } from "./contrast.ts";
import type { Oklch, RGBA } from "./contrast.ts";
import { chromiumFrom } from "./render.ts";

const BLACK: RGBA = { r: 0, g: 0, b: 0, a: 1 };
const WHITE: RGBA = { r: 255, g: 255, b: 255, a: 1 };
const NEUTRAL_CHROMA = 0.06;
const CHROMATIC_CHROMA = 0.05;
const TEXT_CONTRAST = 12;
const DUPLICATE_DISTANCE = 0.04;
const FETCH_TIMEOUT = 15000;

/** Where a role's colour came from: a palette entry, a derivation, or an adjusted palette entry. */
export type RoleSource = "palette" | "derived" | "adjusted";

/** One theme role: its hex, where it came from, its contrast against the canvas, and a warning's detail. */
export type Role = {
  hex: string;
  source: RoleSource;
  index?: number;
  from?: string;
  contrast: number;
};

/** The theme's colour roles, mapped from a palette, with the canvas's text choice and warnings. */
export type MappedPalette = {
  scheme: "light" | "dark";
  canvas: { background: Role };
  text: { color: Role; secondary: Role; muted: Role };
  color: { primary: Role; accent: Role | null; surface: Role };
  border: { color: Role };
  onPrimary: "black" | "white";
  warnings: string[];
};

/** A palette from a source, before it is mapped onto the roles. */
export type PaletteCandidate = {
  name: string;
  colors: string[];
};

/** A minimal response the palette sources read; a test's fake fetch answers it. */
export type FetchResponse = {
  ok: boolean;
  status: number;
  json(): Promise<unknown>;
  text(): Promise<string>;
};

/**
 * A `fetch` the sources take: the global one by default, a fake in a test, so no test touches the
 * network.
 */
export type FetchLike = (url: string, init?: { method?: string; headers?: Record<string, string>; body?: string; signal?: AbortSignal }) => Promise<FetchResponse>;

type Entry = {
  hex: string;
  rgba: RGBA;
  oklch: Oklch;
  index: number;
};

const clamp01 = (value: number): number => (value < 0 ? 0 : value > 1 ? 1 : value);

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

const hueDistance = (a: number, b: number): number => {
  const d = Math.abs(a - b) % 360;
  return d > 180 ? 360 - d : d;
};

const entryOf = (color: string, index: number): Entry => {
  const rgba = parseColor(color);
  if (!rgba) throw new Error(`cannot read colour "${color}"`);
  return { hex: toHex(rgba), rgba, oklch: toOklch(rgba), index };
};

const derived = (color: OklchInput): Entry => {
  const rgba = fromOklch(color);
  return { hex: toHex(rgba), rgba, oklch: toOklch(rgba), index: -1 };
};

const oklchHex = (color: OklchInput): string => toHex(fromOklch(color));

const roleOf = (entry: Entry, canvas: RGBA): Role =>
  entry.index >= 0
    ? { hex: entry.hex, source: "palette", index: entry.index, contrast: contrastRatio(entry.rgba, canvas) }
    : { hex: entry.hex, source: "derived", contrast: contrastRatio(entry.rgba, canvas) };

const firstLightness = (fromL: number, towardL: number, hue: number, chroma: number, threshold: number, canvas: RGBA): Entry => {
  const step = towardL < fromL ? -0.0025 : 0.0025;
  for (let l = fromL + step; step < 0 ? l >= 0 : l <= 1; l += step) {
    const candidate = fromOklch({ l, c: chroma, h: hue });
    if (contrastRatio(candidate, canvas) >= threshold) return derived({ l, c: chroma, h: hue });
  }
  return derived({ l: towardL < fromL ? 0 : 1, c: chroma, h: hue });
};

/**
 * Map palette colours onto the theme's colour roles for one scheme, measuring contrast against
 * the canvas and adjusting a primary that misses the floor.
 *
 * @param colors The palette's hex colours, most important or most populous first.
 * @param options The scheme the roles are for; light by default.
 * @returns The mapped roles, the on-primary choice and any warnings.
 */
export const mapPalette = (colors: string[], options: { scheme: "light" | "dark" } = { scheme: "light" }): MappedPalette => {
  if (colors.length === 0) throw new Error("a palette needs at least one colour");
  const scheme = options.scheme;
  const entries = colors.map((color, index) => entryOf(color, index));
  const warnings: string[] = [];

  const pick = (pool: Entry[], highest: boolean): Entry => {
    let best = pool[0] as Entry;
    for (const entry of pool) {
      if (highest ? entry.oklch.l > best.oklch.l : entry.oklch.l < best.oklch.l) best = entry;
    }
    return best;
  };

  const textExtreme = scheme === "light" ? BLACK : WHITE;
  const canvasNeutrals = entries.filter(
    (entry) =>
      entry.oklch.c < NEUTRAL_CHROMA &&
      (scheme === "light" ? entry.oklch.l >= 0.5 : entry.oklch.l <= 0.5) &&
      contrastRatio(entry.rgba, textExtreme) >= 7,
  );

  let canvasEntry: Entry;
  if (canvasNeutrals.length > 0) {
    canvasEntry = pick(canvasNeutrals, scheme === "light");
  } else {
    const hue = (entries[0] as Entry).oklch.h;
    canvasEntry = derived({ l: scheme === "light" ? 0.97 : 0.17, c: 0.012, h: hue });
  }
  const canvasRole: Role = {
    hex: canvasEntry.hex,
    source: canvasEntry.index >= 0 ? "palette" : "derived",
    ...(canvasEntry.index >= 0 ? { index: canvasEntry.index } : {}),
    contrast: 1,
  };
  const canvas = canvasEntry.rgba;

  const readable7 = entries.filter((entry) => entry.oklch.c < NEUTRAL_CHROMA && contrastRatio(entry.rgba, canvas) >= 7);
  const strongest = readable7.slice().sort((a, b) => contrastRatio(b.rgba, canvas) - contrastRatio(a.rgba, canvas))[0];
  let textEntry: Entry;
  if (strongest && contrastRatio(strongest.rgba, canvas) >= TEXT_CONTRAST) {
    textEntry = strongest;
  } else {
    const toward = scheme === "light" ? 0 : 1;
    const hue = strongest ? strongest.oklch.h : canvasEntry.oklch.h;
    const chroma = strongest ? Math.min(strongest.oklch.c, 0.03) : 0.03;
    textEntry = firstLightness(canvasEntry.oklch.l, toward, hue, chroma, TEXT_CONTRAST, canvas);
  }
  const textRole = roleOf(textEntry, canvas);

  const secondaryEntry = firstLightness(canvasEntry.oklch.l, textEntry.oklch.l, textEntry.oklch.h, textEntry.oklch.c, 7, canvas);
  const mutedEntry = firstLightness(canvasEntry.oklch.l, textEntry.oklch.l, textEntry.oklch.h, textEntry.oklch.c, 4.5, canvas);

  const chromatic = entries.filter((entry) => entry.oklch.c >= CHROMATIC_CHROMA).sort((a, b) => b.oklch.c - a.oklch.c);
  const primaryFits = (rgba: RGBA): boolean => {
    const best = Math.max(contrastRatio(rgba, BLACK), contrastRatio(rgba, WHITE));
    return best >= 4.5 && contrastRatio(rgba, canvas) >= 3;
  };

  const nearestFitting = (target: Entry, fits: (rgba: RGBA) => boolean): Entry => {
    let bestL = target.oklch.l;
    let bestDistance = Infinity;
    for (let step = 1; step < 100; step++) {
      const l = step / 100;
      if (!fits(fromOklch({ l, c: target.oklch.c, h: target.oklch.h }))) continue;
      const distance = Math.abs(l - target.oklch.l);
      if (distance < bestDistance) {
        bestDistance = distance;
        bestL = l;
      }
    }
    const entry = derived({ l: bestL, c: target.oklch.c, h: target.oklch.h });
    entry.index = -1;
    return entry;
  };

  let primaryEntry: Entry | null = chromatic.find((entry) => primaryFits(entry.rgba)) ?? null;
  let primaryOriginal = "";
  if (!primaryEntry) {
    const strongest = entries.slice().sort((a, b) => b.oklch.c - a.oklch.c)[0] as Entry;
    const target = chromatic[0] ?? strongest;
    if (chromatic.length === 0) {
      warnings.push(`no strong colour: every colour is near-neutral, so the primary is derived from ${target.hex}; consider another palette`);
    }
    primaryOriginal = target.hex;
    primaryEntry = nearestFitting(target, primaryFits);
    warnings.push(`primary adjusted from ${primaryOriginal}`);
  }

  const primary = primaryEntry;
  const primaryAdjusted = primaryOriginal !== "";
  const primaryRole: Role = {
    hex: primary.hex,
    source: primaryAdjusted ? "adjusted" : "palette",
    ...(primaryAdjusted ? { from: primaryOriginal } : { index: primary.index }),
    contrast: contrastRatio(primary.rgba, canvas),
  };
  const onPrimary = contrastRatio(primary.rgba, WHITE) >= contrastRatio(primary.rgba, BLACK) ? "white" : "black";

  let accentRole: Role | null = null;
  const accentSource = chromatic.find((entry) => entry.index !== primary.index && hueDistance(entry.oklch.h, primary.oklch.h) >= 40);
  if (accentSource) {
    if (contrastRatio(accentSource.rgba, canvas) >= 3) {
      accentRole = roleOf(accentSource, canvas);
    } else {
      const adjusted = nearestFitting(accentSource, (rgba) => contrastRatio(rgba, canvas) >= 3);
      accentRole = { hex: adjusted.hex, source: "adjusted", from: accentSource.hex, contrast: contrastRatio(adjusted.rgba, canvas) };
      warnings.push(`accent adjusted from ${accentSource.hex}`);
    }
  } else {
    warnings.push("no accent: the palette has no second colour 40° from the primary; one strong colour is preferred");
  }

  const surfaceEntry = derived({
    l: clamp01(canvasEntry.oklch.l + (textEntry.oklch.l > canvasEntry.oklch.l ? 0.03 : -0.03)),
    c: canvasEntry.oklch.c,
    h: canvasEntry.oklch.h,
  });
  const surfaceRole: Role = { hex: surfaceEntry.hex, source: "derived", contrast: contrastRatio(surfaceEntry.rgba, canvas) };

  const borderEntry = firstLightness(canvasEntry.oklch.l, textEntry.oklch.l, canvasEntry.oklch.h, canvasEntry.oklch.c, 1.6, canvas);
  const borderRole: Role = { hex: borderEntry.hex, source: "derived", contrast: contrastRatio(borderEntry.rgba, canvas) };

  if (chromatic.length >= 2 && chromatic.every((entry) => hueDistance(entry.oklch.h, primary.oklch.h) <= 30)) {
    warnings.push("one hue family: every chromatic colour sits within 30° of the primary");
  }

  return {
    scheme,
    canvas: { background: canvasRole },
    text: { color: textRole, secondary: roleOf(secondaryEntry, canvas), muted: roleOf(mutedEntry, canvas) },
    color: { primary: primaryRole, accent: accentRole, surface: surfaceRole },
    border: { color: borderRole },
    onPrimary,
    warnings,
  };
};

/** The OKLCH channels a palette mapping builds shades from. */
type OklchInput = { l: number; c: number; h: number; alpha?: number };

const indentLines = (lines: string[], spaces: number): string[] => {
  const prefix = " ".repeat(spaces);
  return lines.map((line) => prefix + line);
};

/**
 * The theme fragment to paste into `defineApp({ theme })`, using the theme's real keys. A dark
 * scheme answers a `dark: { … }` block.
 *
 * @param mapped The mapped palette.
 * @returns The object literal, as text.
 */
export const themeFragment = (mapped: MappedPalette): string => {
  const lines = [
    `canvas: { background: "${mapped.canvas.background.hex}" },`,
    `text: { color: "${mapped.text.color.hex}", secondary: "${mapped.text.secondary.hex}", muted: "${mapped.text.muted.hex}" },`,
    mapped.color.accent
      ? `color: { primary: "${mapped.color.primary.hex}", accent: "${mapped.color.accent.hex}", surface: "${mapped.color.surface.hex}" },`
      : `color: { primary: "${mapped.color.primary.hex}", surface: "${mapped.color.surface.hex}" },`,
    `border: { color: "${mapped.border.color.hex}" },`,
  ];
  if (mapped.scheme === "dark") {
    return ["dark: {", ...indentLines(lines, 2), "},"].join("\n");
  }
  return ["{", ...indentLines(lines, 2), "}"].join("\n");
};

/** A deterministic PRNG, so k-means picks the same seeds on every run. */
const mulberry32 = (seed: number): (() => number) => {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

const labOf = (pixel: RGBA): { l: number; a: number; b: number } => {
  const color = toOklch(pixel);
  const radians = (color.h * Math.PI) / 180;
  return { l: color.l, a: color.c * Math.cos(radians), b: color.c * Math.sin(radians) };
};

const labDistance = (a: { l: number; a: number; b: number }, b: { l: number; a: number; b: number }): number =>
  Math.hypot(a.l - b.l, a.a - b.a, a.b - b.b);

/**
 * Find up to `k` colours in a pixel set with deterministic k-means++ seeding in OKLab, sorted by
 * population, near-duplicates (OKLab distance below 0.04) merged. Pure: the browser step hands it
 * pixels.
 *
 * @param pixels The sampled pixels.
 * @param k The most colours to answer; 6 by default.
 * @returns The colours as hex strings, most populous first.
 */
export const kmeansColors = (pixels: readonly RGBA[], k = 6): string[] => {
  if (pixels.length === 0) return [];
  const points = pixels.map(labOf);
  const clusters = Math.max(1, Math.min(k, points.length));
  const random = mulberry32(0x9e3779b9);

  const first = Math.floor(random() * points.length);
  const centroids: { l: number; a: number; b: number }[] = [points[first] as { l: number; a: number; b: number }];
  while (centroids.length < clusters) {
    const distances = points.map((point) => {
      let nearest = Infinity;
      for (const centroid of centroids) nearest = Math.min(nearest, labDistance(point, centroid));
      return nearest * nearest;
    });
    const total = distances.reduce((sum, value) => sum + value, 0);
    if (total === 0) break;
    let target = random() * total;
    let chosen = points.length - 1;
    for (let i = 0; i < distances.length; i++) {
      target -= distances[i] as number;
      if (target <= 0) {
        chosen = i;
        break;
      }
    }
    centroids.push(points[chosen] as { l: number; a: number; b: number });
  }

  let assignment: number[] = [];
  for (let iteration = 0; iteration < 25; iteration++) {
    const next = points.map((point) => {
      let best = 0;
      let bestDistance = Infinity;
      for (let i = 0; i < centroids.length; i++) {
        const distance = labDistance(point, centroids[i] as { l: number; a: number; b: number });
        if (distance < bestDistance) {
          bestDistance = distance;
          best = i;
        }
      }
      return best;
    });
    const sums = centroids.map(() => ({ l: 0, a: 0, b: 0, count: 0 }));
    for (let i = 0; i < points.length; i++) {
      const cluster = next[i] as number;
      const point = points[i] as { l: number; a: number; b: number };
      const sum = sums[cluster] as { l: number; a: number; b: number; count: number };
      sum.l += point.l;
      sum.a += point.a;
      sum.b += point.b;
      sum.count += 1;
    }
    for (let i = 0; i < centroids.length; i++) {
      const sum = sums[i] as { l: number; a: number; b: number; count: number };
      if (sum.count > 0) centroids[i] = { l: sum.l / sum.count, a: sum.a / sum.count, b: sum.b / sum.count };
    }
    assignment = next;
  }

  const counts = centroids.map(() => 0);
  for (const cluster of assignment) counts[cluster] = (counts[cluster] ?? 0) + 1;
  const ordered = centroids
    .map((centroid, index) => ({ centroid, count: counts[index] ?? 0 }))
    .sort((a, b) => b.count - a.count);

  const kept: { l: number; a: number; b: number }[] = [];
  for (const item of ordered) {
    if (kept.some((centroid) => labDistance(centroid, item.centroid) < DUPLICATE_DISTANCE)) continue;
    kept.push(item.centroid);
  }
  return kept.map((centroid) => {
    const chroma = Math.hypot(centroid.a, centroid.b);
    let hue = (Math.atan2(centroid.b, centroid.a) * 180) / Math.PI;
    if (hue < 0) hue += 360;
    return oklchHex({ l: centroid.l, c: chroma, h: hue });
  });
};

interface PalettePage {
  setContent(html: string, options?: { waitUntil?: string }): Promise<void>;
  evaluate<T>(expression: string): Promise<T>;
  close(): Promise<void>;
}

interface PaletteBrowser {
  newPage(options?: { viewport?: { width: number; height: number } }): Promise<PalettePage>;
  close(): Promise<void>;
}

const imageMime = (path: string): string => {
  switch (extname(path).toLowerCase()) {
    case ".jpg":
    case ".jpeg":
      return "image/jpeg";
    case ".webp":
      return "image/webp";
    case ".gif":
      return "image/gif";
    default:
      return "image/png";
  }
};

const sampleScript = `(async () => {
  const img = document.querySelector("img");
  if (!img) return null;
  if (!img.complete) await new Promise((resolve) => {
    img.addEventListener("load", resolve, { once: true });
    img.addEventListener("error", resolve, { once: true });
  });
  if (!img.naturalWidth || !img.naturalHeight) return null;
  const canvas = document.createElement("canvas");
  canvas.width = 64;
  canvas.height = 64;
  const context = canvas.getContext("2d");
  if (!context) return null;
  context.drawImage(img, 0, 0, 64, 64);
  const data = context.getImageData(0, 0, 64, 64).data;
  const out = [];
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] > 0) out.push([data[i], data[i + 1], data[i + 2]]);
  }
  return out;
})()`;

/**
 * Sample a photograph's colours: draw it into a 64×64 canvas in headless Chromium, read the
 * pixels, then k-means them.
 *
 * @param projectDir The project folder, for the project's Playwright.
 * @param path The image file.
 * @returns The palette, most populous first.
 */
export const colorsFromImage = async (projectDir: string, path: string): Promise<string[]> => {
  let bytes: Buffer;
  try {
    bytes = readFileSync(path);
  } catch (error) {
    throw new Error(`cannot read image ${path}: ${error instanceof Error ? error.message : String(error)}`);
  }
  const dataUrl = `data:${imageMime(path)};base64,${bytes.toString("base64")}`;
  const chromium = await chromiumFrom(projectDir);
  const browser = (await chromium.launch()) as unknown as PaletteBrowser;
  try {
    const page = await browser.newPage({ viewport: { width: 80, height: 80 } });
    try {
      await page.setContent(`<img src="${dataUrl}" alt="" />`, { waitUntil: "load" });
      const raw = await page.evaluate<unknown>(sampleScript);
      if (!Array.isArray(raw) || raw.length === 0) throw new Error(`cannot read image ${path}: it has no pixels`);
      const pixels: RGBA[] = [];
      for (const item of raw) {
        if (!Array.isArray(item) || item.length < 3) continue;
        const [r, g, b] = item;
        if (typeof r !== "number" || typeof g !== "number" || typeof b !== "number") continue;
        pixels.push({ r, g, b, a: 1 });
      }
      if (pixels.length === 0) throw new Error(`cannot read image ${path}: it has no pixels`);
      return kmeansColors(pixels, 6);
    } finally {
      await page.close();
    }
  } finally {
    await browser.close();
  }
};

const fetchJson = async (fetchImpl: FetchLike, url: string, init?: { method?: string; headers?: Record<string, string>; body?: string }): Promise<unknown> => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT);
  try {
    const response = await fetchImpl(url, { ...init, signal: controller.signal });
    if (!response.ok) throw new Error(`${url} answered ${response.status}`);
    return await response.json();
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") throw new Error(`${url} timed out after 15 s`);
    throw error;
  } finally {
    clearTimeout(timer);
  }
};

const normalizeHex = (text: string): string => {
  const rgba = parseColor(text);
  if (!rgba) throw new Error(`cannot read colour "${text}"`);
  return toHex(rgba);
};

const HUEMINT_ADJACENCY: string[] = [
  ["0", "65", "65", "65", "65"],
  ["65", "0", "15", "15", "15"],
  ["65", "15", "0", "15", "15"],
  ["65", "15", "15", "0", "15"],
  ["65", "15", "15", "15", "0"],
].flat();

/**
 * Ask Huemint's public API for palettes. `seed` locks colour 0, the background. The public API is
 * free for non-commercial use.
 *
 * @param fetchImpl The fetch to use; the global one by default.
 * @param options `seed` fixes colour 0 (the background).
 * @returns The candidate palettes, best first.
 */
export const huemintPalettes = async (fetchImpl: FetchLike = fetch, options: { seed?: string } = {}): Promise<PaletteCandidate[]> => {
  const palette = ["-", "-", "-", "-", "-"];
  if (options.seed) palette[0] = normalizeHex(options.seed);
  const body = JSON.stringify({
    mode: "transformer",
    num_colors: 5,
    temperature: "1.2",
    num_results: 5,
    adjacency: HUEMINT_ADJACENCY,
    palette,
  });
  const json = await fetchJson(fetchImpl, "https://api.huemint.com/color", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body,
  });
  if (!isRecord(json) || !Array.isArray(json.results)) throw new Error("Huemint answered an unexpected shape");
  const candidates: PaletteCandidate[] = [];
  for (const result of json.results) {
    if (!isRecord(result) || !Array.isArray(result.palette)) continue;
    const colors: string[] = [];
    for (const color of result.palette) {
      if (typeof color !== "string") continue;
      const rgba = parseColor(color);
      if (rgba) colors.push(toHex(rgba));
    }
    if (colors.length >= 2) candidates.push({ name: `huemint ${candidates.length + 1}`, colors });
  }
  if (candidates.length === 0) throw new Error("Huemint answered no usable palettes");
  return candidates;
};

/**
 * Read a Lospec palette by slug.
 *
 * @param slug The palette slug, as in the Lospec URL.
 * @param fetchImpl The fetch to use; the global one by default.
 * @returns The one candidate palette.
 */
export const lospecPalette = async (slug: string, fetchImpl: FetchLike = fetch): Promise<PaletteCandidate> => {
  const url = `https://lospec.com/palette-list/${encodeURIComponent(slug)}.json`;
  const json = await fetchJson(fetchImpl, url);
  if (!isRecord(json) || !Array.isArray(json.colors)) throw new Error(`Lospec answered an unexpected shape for ${slug}`);
  const colors: string[] = [];
  for (const color of json.colors) {
    if (typeof color !== "string") continue;
    const rgba = parseColor(color.startsWith("#") ? color : `#${color}`);
    if (rgba) colors.push(toHex(rgba));
  }
  if (colors.length < 2) throw new Error(`Lospec palette ${slug} has no usable colours`);
  const name = typeof json.name === "string" ? json.name : slug;
  return { name, colors };
};
