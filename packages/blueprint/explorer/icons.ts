/**
 * @file Lucide icons in the explorer, from the subset the build writes beside it (`icons.json`):
 * the kinds' icons, the nodes' own and the few the explorer's controls draw.
 */
import { app } from "./state.ts";

/** The icons the explorer's own controls use; the build adds them to the subset. */
export const UI_ICONS = [
  "search",
  "minus",
  "plus",
  "maximize",
  "sun",
  "moon",
  "x",
  "chevron-right",
  "arrow-right",
  "arrow-left",
  "arrow-left-right",
  "map",
  "house",
  "scale",
  "flag",
  "file-code",
  "corner-left-up",
  "workflow",
  "refresh-cw",
  "database",
  "compass",
  "target",
] as const;

/**
 * An icon as an inline SVG element, 1em square in the current colour; an empty span when the
 * subset has no icon of that name.
 */
export const icon = (name: string, label?: string): Element => {
  const body = app.icons[name];
  if (!body) return document.createElement("span");
  const holder = document.createElement("span");
  holder.className = "icon";
  holder.innerHTML = `<svg viewBox="0 0 24 24" width="1em" height="1em" aria-hidden="${label ? "false" : "true"}">${body}</svg>`;
  if (label) holder.setAttribute("aria-label", label);
  return holder;
};
