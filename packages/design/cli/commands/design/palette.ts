/**
 * @file `light design:palette`: turn colours from a palette site, a photograph, Huemint or Lospec
 * into the theme's colour roles, measure them, and print the fragment to paste into
 * `defineApp({ theme })`. It writes nothing.
 */
import { resolve } from "node:path";
import { defineCommand } from "@lightstart/cli";
import { projectRoot } from "../../../canvas.ts";
import { parseColor, toHex } from "../../../contrast.ts";
import { colorsFromImage, huemintPalettes, lospecPalette, mapPalette, themeFragment } from "../../../palette.ts";
import type { MappedPalette, PaletteCandidate, Role } from "../../../palette.ts";

const splitColors = (text: string): string[] => text.split(/[\s,]+/).map((part) => part.trim()).filter(Boolean);

const roleLines = (mapped: MappedPalette): [string, Role | null][] => [
  ["canvas.background", mapped.canvas.background],
  ["text.color", mapped.text.color],
  ["text.secondary", mapped.text.secondary],
  ["text.muted", mapped.text.muted],
  ["color.primary", mapped.color.primary],
  ["color.accent", mapped.color.accent],
  ["color.surface", mapped.color.surface],
  ["border.color", mapped.border.color],
];

const sourceText = (role: Role): string => {
  if (role.source === "palette") return `palette ${role.index ?? ""}`.trim();
  if (role.source === "adjusted") return `adjusted from ${role.from ?? "?"}`;
  return "derived";
};

export default defineCommand({
  description: "Map colours from outside the model onto the theme's colour roles",
  usage: "light design:palette (--colors <list> | --image <path> | --huemint [--seed <hex>] | --lospec <slug>) [--scheme light|dark] [--pick <n>] [--json]",
  args: {
    colors: { description: 'Comma-separated colours, e.g. "#264653,#2a9d8f"' },
    image: { description: "A photograph whose colours to sample" },
    huemint: { flag: true, description: "Ask Huemint's public API (free for non-commercial use)" },
    seed: { description: "With --huemint, locks colour 0, the background" },
    lospec: { description: "A Lospec palette slug, e.g. sweetie-16" },
    scheme: { default: "light", choices: ["light", "dark"], description: "The scheme to map onto" },
    pick: { description: "Which candidate's fragment to print (1-based; default: the first)" },
    json: { flag: true, description: "Print the mapped candidates as JSON" },
  },
  async run(ctx, { colors, image, huemint, seed, lospec, scheme, pick, json }) {
    const projectDir = projectRoot(ctx.projectDir);
    const chosenSources = [Boolean(colors), Boolean(image), Boolean(huemint), Boolean(lospec)].filter(Boolean).length;
    if (chosenSources !== 1) {
      ctx.log.error("name exactly one source: --colors <list>, --image <path>, --huemint [--seed <hex>] or --lospec <slug>");
      return 1;
    }
    if (seed && !huemint) {
      ctx.log.error("--seed only applies to --huemint");
      return 1;
    }

    let candidates: PaletteCandidate[];
    try {
      if (colors) {
        const list = splitColors(colors);
        if (list.length < 2 || list.length > 10) {
          ctx.log.error(`--colors takes 2 to 10 colours, not ${list.length}`);
          return 1;
        }
        const normalized = list.map((color) => {
          const rgba = parseColor(color);
          if (!rgba) throw new Error(`cannot read colour "${color}"`);
          return toHex(rgba);
        });
        candidates = [{ name: "colors", colors: normalized }];
      } else if (image) {
        candidates = [{ name: image, colors: await colorsFromImage(projectDir, resolve(ctx.cwd, image)) }];
      } else if (lospec) {
        candidates = [await lospecPalette(lospec)];
      } else {
        candidates = await huemintPalettes(fetch, seed ? { seed } : {});
      }
    } catch (error) {
      ctx.log.error(error instanceof Error ? error.message : String(error));
      return 1;
    }

    const mapped = candidates.map((candidate) => mapPalette(candidate.colors, { scheme }));
    if (huemint && !json) ctx.log.log("Huemint's public API is free for non-commercial use.");

    if (json) {
      process.stdout.write(`${JSON.stringify(mapped, null, 2)}\n`);
      return 0;
    }

    for (let index = 0; index < candidates.length; index++) {
      const candidate = candidates[index] as PaletteCandidate;
      const current = mapped[index] as MappedPalette;
      ctx.log.log(`${index + 1}. ${candidate.name} (${candidate.colors.length} colours)`);
      for (const [label, role] of roleLines(current)) {
        if (!role) {
          ctx.log.log(`   ${label.padEnd(18)} (none)`);
          continue;
        }
        ctx.log.log(`   ${label.padEnd(18)} ${role.hex}  ${sourceText(role).padEnd(24)} ${role.contrast.toFixed(2)}:1`);
      }
      ctx.log.log(`   ${"on-primary".padEnd(18)} ${current.onPrimary}`);
      for (const warning of current.warnings) ctx.log.log(`   warning: ${warning}`);
    }

    let chosen = 0;
    if (candidates.length > 1) {
      if (pick === undefined) {
        chosen = 0;
      } else {
        const asked = Number(pick);
        if (!Number.isInteger(asked) || asked < 1 || asked > candidates.length) {
          ctx.log.error(`--pick takes a number from 1 to ${candidates.length}`);
          return 1;
        }
        chosen = asked - 1;
      }
    }
    const fragment = mapped[chosen] as MappedPalette;
    if (fragment.scheme === "dark") {
      ctx.log.log("theme fragment (dark scheme; paste under the theme's `dark` key):");
    } else {
      ctx.log.log("theme fragment:");
    }
    ctx.log.log(themeFragment(fragment));
    if (candidates.length > 1) {
      const next = chosen + 1 < candidates.length ? chosen + 2 : 1;
      ctx.log.log(`pass --pick ${next} to print another candidate's fragment`);
    }
    return 0;
  },
});
