/**
 * @file `@lightstart/design`: a project's design canvases, their boards built, previewed, served,
 * laid out in bands, rendered to PNG and checked by `light design`; the `design/AGENTS.md` guide it
 * writes; and the palette mapping and contrast maths behind `design:palette` and `design:check`.
 */
export { buildCanvas, canvasDir, canvasInfo, canvasNames, projectRoot, readCanvasIndex, writePreview } from "./canvas.ts";
export { checkBoard, RULES } from "./check.ts";
export { dedupeCanvas } from "./dedupe.ts";
export { composite, contrastRatio, fromOklch, parseColor, readable, relativeLuminance, toHex, toOklch } from "./contrast.ts";
export { DESIGN_GUIDE_END, DESIGN_GUIDE_START, DESIGN_SKILL_SOURCE, designGuideTemplate, designSkillTemplate, refreshDesignGuide, refreshDesignSkill, writeDesignGuide, writeDesignSkill } from "./guide.ts";
export { inspectCanvas, inspectPlan } from "./inspect.ts";
export { layoutCanvas } from "./layout.ts";
export { colorsFromImage, huemintPalettes, kmeansColors, lospecPalette, mapPalette, themeFragment } from "./palette.ts";
export { previewPage } from "./preview.ts";
export { chromiumFrom, planRenders, renderCanvas, renderPlan } from "./render.ts";
export { listenCanvas, listenCanvases, serveCanvas, serveCanvases, serveUntilSignal } from "./serve.ts";
export type { BoardFacts, ElementBox, ElementFacts, Finding, Rule, Severity } from "./check.ts";
export type { Oklch, OklchInput, RGBA } from "./contrast.ts";
export type { DesignGuideRefresh, DesignGuideStatus } from "./guide.ts";
export type { FetchLike, FetchResponse, MappedPalette, PaletteCandidate, Role, RoleSource } from "./palette.ts";
export type {
  BoardIndex,
  BuildResult,
  CanvasIndex,
  CanvasInfo,
  CanvasServer,
  CanvasSource,
  DedupeResult,
  LayoutBand,
  LayoutBoard,
  LayoutCanvas,
  LayoutOptions,
  NoteIndex,
  PreviewOptions,
  RenderPlan,
  RenderTarget,
  ServeOptions,
} from "./types.ts";
