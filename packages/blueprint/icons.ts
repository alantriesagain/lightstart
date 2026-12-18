/**
 * @file Lucide icon bodies read once from `@iconify-json/lucide`, with aliases resolved to their
 * parent icon. Node-only.
 */
import { createRequire } from "node:module";

type IconSet = {
  icons: Record<string, { body: string }>;
  aliases: Record<string, { parent: string }>;
};

const isObject = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const parseSet = (value: unknown): IconSet => {
  if (!isObject(value)) throw new Error("@iconify-json/lucide/icons.json is not an object");
  const icons: Record<string, { body: string }> = {};
  if (isObject(value["icons"])) {
    for (const [name, icon] of Object.entries(value["icons"])) {
      if (isObject(icon) && typeof icon["body"] === "string") icons[name] = { body: icon["body"] };
    }
  }
  const aliases: Record<string, { parent: string }> = {};
  if (isObject(value["aliases"])) {
    for (const [name, alias] of Object.entries(value["aliases"])) {
      if (isObject(alias) && typeof alias["parent"] === "string") aliases[name] = { parent: alias["parent"] };
    }
  }
  return { icons, aliases };
};

let loaded: IconSet | undefined;

const icons = (): IconSet => {
  if (!loaded) {
    const require = createRequire(import.meta.url);
    loaded = parseSet(require("@iconify-json/lucide/icons.json") as unknown);
  }
  return loaded;
};

/**
 * The body of a 24×24 Lucide icon by name, its aliases resolved to the icon they name.
 *
 * @param name The icon name, such as `house` or `home`.
 * @returns The icon's SVG body, or undefined when no such icon exists.
 */
export const lucideIcon = (name: string): string | undefined => {
  const set = icons();
  const seen = new Set<string>();
  let current = name;
  while (!seen.has(current)) {
    seen.add(current);
    const icon = set.icons[current];
    if (icon) return icon.body;
    const alias = set.aliases[current];
    if (!alias) return undefined;
    current = alias.parent;
  }
  return undefined;
};
