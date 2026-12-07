/**
 * @file Colour maths for the design checks: parsing the colour strings a browser hands back
 * (`rgb()`, `rgba()`, `color(srgb …)`, `oklch()`, `oklab()`, `lab()`, `lch()`, and hex), alpha
 * compositing, relative luminance and the WCAG contrast ratio. Pure and browser-free so a palette
 * command can reuse it.
 */

/** A colour with 8-bit channels and an alpha from 0 to 1. */
export type RGBA = {
  r: number;
  g: number;
  b: number;
  a: number;
};

const clamp = (value: number, low: number, high: number): number => (value < low ? low : value > high ? high : value);

const clamp01 = (value: number): number => clamp(value, 0, 1);

const numberToken = (token: string, scale = 1): number | null => {
  const text = token.trim();
  if (!text) return null;
  if (text.endsWith("%")) {
    const n = Number(text.slice(0, -1));
    return Number.isFinite(n) ? (n / 100) * scale : null;
  }
  const n = Number(text);
  return Number.isFinite(n) ? n : null;
};

const hueToken = (token: string): number | null => {
  const text = token.trim().toLowerCase();
  for (const suffix of ["deg", "grad", "rad", "turn"]) {
    if (!text.endsWith(suffix)) continue;
    const n = Number(text.slice(0, -suffix.length));
    if (!Number.isFinite(n)) return null;
    if (suffix === "grad") return (n * 360) / 400;
    if (suffix === "rad") return (n * 180) / Math.PI;
    if (suffix === "turn") return n * 360;
    return n;
  }
  const n = Number(text);
  return Number.isFinite(n) ? n : null;
};

const fromHex = (text: string): RGBA | null => {
  const hex = text.slice(1);
  if (![3, 4, 6, 8].includes(hex.length)) return null;
  const digits = hex.length <= 4 ? [...hex].map((digit) => digit + digit) : hex.match(/../g) ?? [];
  if (digits.length !== 3 && digits.length !== 4) return null;
  const channel = (index: number): number => Number.parseInt(digits[index] ?? "0", 16);
  if (digits.some((part) => !/^[0-9a-f]{2}$/i.test(part))) return null;
  return { r: channel(0), g: channel(1), b: channel(2), a: digits.length === 4 ? channel(3) / 255 : 1 };
};

const srgbToLinear = (channel: number): number => {
  const c = channel / 255;
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
};

const linearToSrgb = (channel: number): number => {
  const c = clamp01(channel);
  return c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055;
};

const linearRgb = (r: number, g: number, b: number): RGBA => ({
  r: clamp01(linearToSrgb(r)) * 255,
  g: clamp01(linearToSrgb(g)) * 255,
  b: clamp01(linearToSrgb(b)) * 255,
  a: 1,
});

const oklabToRgb = (l: number, a: number, b: number, alpha: number): RGBA => {
  const lc = l + 0.3963377774 * a + 0.2158037573 * b;
  const mc = l - 0.1055613458 * a - 0.0638541728 * b;
  const sc = l - 0.0894841775 * a - 1.291485548 * b;
  const L = lc * lc * lc;
  const M = mc * mc * mc;
  const S = sc * sc * sc;
  const r = 4.0767416621 * L - 3.3077115913 * M + 0.2309699292 * S;
  const g = -1.2684380046 * L + 2.6097574011 * M - 0.3413193965 * S;
  const b2 = -0.0041960863 * L - 0.7034186147 * M + 1.707614701 * S;
  return { ...linearRgb(r, g, b2), a: clamp01(alpha) };
};

const labToRgb = (l: number, a: number, b: number, alpha: number): RGBA => {
  const fy = (l + 16) / 116;
  const fx = fy + a / 500;
  const fz = fy - b / 200;
  const inverse = (t: number): number => (t * t * t > 0.008856 ? t * t * t : (t - 16 / 116) / 7.787);
  const x = 0.95047 * inverse(fx);
  const y = inverse(fy);
  const z = 1.08883 * inverse(fz);
  const r = 3.2406 * x - 1.5372 * y - 0.4986 * z;
  const g = -0.9689 * x + 1.8758 * y + 0.0415 * z;
  const b2 = 0.0557 * x - 0.204 * y + 1.057 * z;
  return { ...linearRgb(r, g, b2), a: clamp01(alpha) };
};

const splitBody = (body: string): { parts: string[]; alpha: string | null } => {
  const slash = body.split("/");
  const main = slash[0] ?? "";
  const alpha = slash[1]?.trim() || null;
  const parts = main.replace(/,/g, " ").trim().split(/\s+/).filter(Boolean);
  return { parts, alpha };
};

const fromRgb = (body: string): RGBA | null => {
  const comma = body.includes(",");
  const { parts, alpha } = splitBody(body);
  const channels = comma && !body.includes("/") ? parts.slice(0, 3) : parts;
  if (channels.length < 3) return null;
  const r = numberToken(channels[0] ?? "", 255);
  const g = numberToken(channels[1] ?? "", 255);
  const b = numberToken(channels[2] ?? "", 255);
  if (r === null || g === null || b === null) return null;
  const alphaToken = comma && !body.includes("/") ? parts[3] : alpha;
  const a = alphaToken ? numberToken(alphaToken, 1) : 1;
  return { r: clamp(r, 0, 255), g: clamp(g, 0, 255), b: clamp(b, 0, 255), a: clamp01(a ?? 1) };
};

const fromSrgb = (body: string): RGBA | null => {
  const { parts, alpha } = splitBody(body);
  if (parts.length < 3) return null;
  const r = numberToken(parts[0] ?? "");
  const g = numberToken(parts[1] ?? "");
  const b = numberToken(parts[2] ?? "");
  if (r === null || g === null || b === null) return null;
  const a = alpha ? numberToken(alpha, 1) : 1;
  return { r: clamp(r * 255, 0, 255), g: clamp(g * 255, 0, 255), b: clamp(b * 255, 0, 255), a: clamp01(a ?? 1) };
};

const fromOklab = (body: string): RGBA | null => {
  const { parts, alpha } = splitBody(body);
  if (parts.length < 3) return null;
  const l = numberToken(parts[0] ?? "", 1);
  const a = numberToken(parts[1] ?? "", 1);
  const b = numberToken(parts[2] ?? "", 1);
  if (l === null || a === null || b === null) return null;
  const alphaValue = alpha ? numberToken(alpha, 1) : 1;
  return oklabToRgb(l, a, b, alphaValue ?? 1);
};

const fromOklchText = (body: string): RGBA | null => {
  const { parts, alpha } = splitBody(body);
  if (parts.length < 3) return null;
  const l = numberToken(parts[0] ?? "", 1);
  const c = numberToken(parts[1] ?? "", 1);
  const h = hueToken(parts[2] ?? "");
  if (l === null || c === null || h === null) return null;
  const radians = (h * Math.PI) / 180;
  const alphaValue = alpha ? numberToken(alpha, 1) : 1;
  return oklabToRgb(l, c * Math.cos(radians), c * Math.sin(radians), alphaValue ?? 1);
};

const fromLab = (body: string): RGBA | null => {
  const { parts, alpha } = splitBody(body);
  if (parts.length < 3) return null;
  const l = numberToken(parts[0] ?? "", 100);
  const a = numberToken(parts[1] ?? "", 1);
  const b = numberToken(parts[2] ?? "", 1);
  if (l === null || a === null || b === null) return null;
  const alphaValue = alpha ? numberToken(alpha, 1) : 1;
  return labToRgb(l, a, b, alphaValue ?? 1);
};

const fromLch = (body: string): RGBA | null => {
  const { parts, alpha } = splitBody(body);
  if (parts.length < 3) return null;
  const l = numberToken(parts[0] ?? "", 100);
  const c = numberToken(parts[1] ?? "", 1);
  const h = hueToken(parts[2] ?? "");
  if (l === null || c === null || h === null) return null;
  const radians = (h * Math.PI) / 180;
  const alphaValue = alpha ? numberToken(alpha, 1) : 1;
  return labToRgb(l, c * Math.cos(radians), c * Math.sin(radians), alphaValue ?? 1);
};

/**
 * Read a CSS colour into 8-bit channels and an alpha, or null when it is not a colour this module
 * knows. Accepts what `getComputedStyle` returns plus hex for callers.
 *
 * @param text The colour string.
 * @returns The colour, or null.
 */
export const parseColor = (text: string): RGBA | null => {
  const value = text.trim().toLowerCase();
  if (!value) return null;
  if (value.startsWith("#")) return fromHex(value);
  const functional = /^([a-z]+)\((.*)\)$/.exec(value);
  if (!functional) return null;
  const name = functional[1];
  const body = functional[2] ?? "";
  switch (name) {
    case "rgb":
    case "rgba":
      return fromRgb(body);
    case "color":
      return body.trim().toLowerCase().startsWith("srgb") ? fromSrgb(body.replace(/^srgb\s*/i, "")) : null;
    case "oklab":
      return fromOklab(body);
    case "oklch":
      return fromOklchText(body);
    case "lab":
      return fromLab(body);
    case "lch":
      return fromLch(body);
    default:
      return null;
  }
};

const toRgba = (color: string | RGBA): RGBA => {
  if (typeof color !== "string") return color;
  const parsed = parseColor(color);
  if (!parsed) throw new Error(`cannot read colour "${color}"`);
  return parsed;
};

/**
 * Composite a top colour over a bottom one, both taking their alpha into account.
 *
 * @param top The colour in front.
 * @param bottom The colour behind.
 * @returns The resulting colour.
 */
export const composite = (top: string | RGBA, bottom: string | RGBA): RGBA => {
  const t = toRgba(top);
  const b = toRgba(bottom);
  const alpha = t.a + b.a * (1 - t.a);
  if (alpha === 0) return { r: 0, g: 0, b: 0, a: 0 };
  const mix = (front: number, back: number): number => (front * t.a + back * b.a * (1 - t.a)) / alpha;
  return { r: mix(t.r, b.r), g: mix(t.g, b.g), b: mix(t.b, b.b), a: alpha };
};

/**
 * WCAG relative luminance of an opaque colour; alpha is ignored, so composite first.
 *
 * @param color The colour.
 * @returns The luminance from 0 to 1.
 */
export const relativeLuminance = (color: string | RGBA): number => {
  const c = toRgba(color);
  return 0.2126 * srgbToLinear(c.r) + 0.7152 * srgbToLinear(c.g) + 0.0722 * srgbToLinear(c.b);
};

/**
 * The WCAG 2 contrast ratio of two opaque colours, from 1 to 21.
 *
 * @param a The first colour.
 * @param b The second colour.
 * @returns The contrast ratio.
 */
export const contrastRatio = (a: string | RGBA, b: string | RGBA): number => {
  const first = relativeLuminance(a);
  const second = relativeLuminance(b);
  const lighter = Math.max(first, second);
  const darker = Math.min(first, second);
  return (lighter + 0.05) / (darker + 0.05);
};

/**
 * Whether a contrast ratio reaches WCAG 2 for its text size: 4.5:1, or 3:1 for large text.
 *
 * @param ratio The measured contrast ratio.
 * @param options `large` when the text is at least 24px, or 18.66px at weight 700 or more.
 * @returns Whether the contrast is enough.
 */
export const readable = (ratio: number, options: { large?: boolean } = {}): boolean => ratio >= (options.large ? 3 : 4.5);

/** A colour in OKLCH: lightness 0–1, chroma, hue in degrees, and alpha. */
export type Oklch = {
  l: number;
  c: number;
  h: number;
  alpha: number;
};

/** The channels an OKLCH colour is built from; alpha is opaque when left out. */
export type OklchInput = {
  l: number;
  c: number;
  h: number;
  alpha?: number;
};

/**
 * Read a colour as OKLCH, the space the palette mapping works in.
 *
 * @param color The colour.
 * @returns Its lightness, chroma, hue (degrees, 0–360) and alpha.
 */
export const toOklch = (color: string | RGBA): Oklch => {
  const c = toRgba(color);
  const r = srgbToLinear(c.r);
  const g = srgbToLinear(c.g);
  const b = srgbToLinear(c.b);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const lightness = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  const a = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const bb = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  const chroma = Math.hypot(a, bb);
  let hue = (Math.atan2(bb, a) * 180) / Math.PI;
  if (hue < 0) hue += 360;
  return { l: clamp01(lightness), c: chroma, h: hue, alpha: c.a };
};

/**
 * Build an sRGB colour from OKLCH, clamped to the gamut.
 *
 * @param color The lightness, chroma, hue in degrees, and optional alpha.
 * @returns The colour.
 */
export const fromOklch = (color: OklchInput): RGBA => {
  const radians = (color.h * Math.PI) / 180;
  return oklabToRgb(color.l, color.c * Math.cos(radians), color.c * Math.sin(radians), color.alpha ?? 1);
};

/**
 * Write a colour as a `#rrggbb` string; alpha is dropped.
 *
 * @param color The colour.
 * @returns The hex string.
 */
export const toHex = (color: string | RGBA): string => {
  const c = toRgba(color);
  const channel = (value: number): string => Math.round(clamp(value, 0, 255)).toString(16).padStart(2, "0");
  return `#${channel(c.r)}${channel(c.g)}${channel(c.b)}`;
};
