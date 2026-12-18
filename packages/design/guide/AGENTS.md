<!-- light:design start: written by light design, edits inside are replaced -->
# Designing in this project

Read this before drawing or restyling UI: a board under `design/`, a view under `src/views/`, a component's look, the theme. The part between the `light:design` markers is light's and `light design` refreshes it; the part after the end marker is this project's and nobody overwrites it. Where the two disagree, the project's section wins, and where the owner's brief disagrees with both, the brief wins, except for the floor and the last group of refused patterns.

## Why this file exists

A model asked for a screen with no direction draws the average of every screen it has seen: the platform font, one blue or violet accent, a centred hero, three identical rounded cards with an icon each, a soft grey shadow under everything, a small uppercase label above every heading. Each choice is safe and the sum is a page nobody remembers. The work here is to make choices on purpose, make them from the subject, and check the result by looking at it.

## The process

1. **Name the subject and the reader.** What the product is, who opens it, and what they came to do. If the brief does not say, decide it, write it in the project's section below, and ask the owner to confirm it.
2. **Name the mode.** *Operate*: the reader completes a task (most apps: a list, a form, a dashboard). *Read*: the reader understands something (docs, an article). *Persuade*: the reader decides or acts (a landing page). *Experience*: the reader is inside the work (a game, a portfolio). The mode sets the density, the type scale and how much the page may perform. An Operate screen opens on the working surface, not on an explanation of it.
3. **Write the direction in one sentence** that only this subject could have: a material, a place, an era, an object the reader knows. "Clean and modern" is not a direction.
4. **Set the theme from it.** Pick the preset that is closest (`default`, `neobrutalist`, `daisy`, `gruvbox-dark`, `gruvbox-light`), then write what differs as the theme object passed to `defineApp({ theme })`: four to six colour roles, a heading face and a body face, and the shape tokens. Record why in the project's section.
5. **Check the plan against the default.** Ask what you would have drawn for any similar product. Each part of the plan that matches that answer either has a reason from the subject or is changed. Say what you changed.
6. **Draw, then build.** Boards on the canvas, views in the app, both from the theme's tokens and light's `lc-*` components. A canvas is built with `light design:build <canvas>` (see [Working a canvas](#working-a-canvas)), never by running its `build.mjs` yourself.
7. **Look at it.** `light design:render <canvas> [board...]` writes each board to a PNG; open the PNGs and read them as the owner will. In the app, take a screenshot at 390, 768 and 1440 px wide. A picture tells you what the markup never will.
8. **Run the check.** `light design:check <canvas> [board...]` reports contrast, the refused patterns and the floor below. Fix its errors in what you drew; read its warnings as questions. An error in a shared part you only reused is reported to the owner, not left unsaid.
9. **Take one thing away.** Before showing it, remove the one element that adds least: a divider, a badge, a second accent, a shadow.

## Light's rules

- **The theme is the only source of tokens.** Colour, type, spacing, radius, shadow and motion live in the theme object. A view or a board reads them as variables (`--color-primary`, `--text-color`, `--text-muted`, `--canvas-background`, `--border-color`, `--spacing-lg`, `--radius-box`) and never writes a raw hex, a pixel radius or a font stack of its own.
- **Restyle a component, never replace it.** Go down this ladder and stop at the first step that does it:
  1. The theme's tokens. The nine shape tokens carry a whole look: `radius.field`, `radius.selector`, `radius.box`, `shadow.field`, `shadow.box`, `shadow.focus`, `motion.lift`, `motion.press`, and `control.weight`, `control.transform`, `control.tracking`.
  2. The theme's `lc` block, for what one component alone should do everywhere (`lc.button["border-radius"]`).
  3. The app's own CSS on the component's class, parts and `--lc-*` variables, for one screen or one instance (`.settings lc-button { --lc-button-border-radius: 0 }`, `lc-card [part~=lc-card-body] { padding: 0 }`). `@lightstart/components`' `STYLING.md` lists each tag's class, parts and variables. The components' CSS sits in the `light-components` cascade layer, so an app rule wins whatever its specificity; when one seems not to apply, the selector does not match: look at the rendered DOM rather than raising specificity.

  A hand-written `<button>`, `<dialog>` or checkbox standing in for an `lc-*` tag is never the fix for a look: it loses the component's keyboard, focus and translations. When the ladder cannot reach what the brief asks, say so and keep the component.
- **Use what light has.** A view writes `lc-*` tags; check `@lightstart/components`' README before drawing a control by hand. A board draws with the same tokens and mirrors the `lc-*` component it stands for, so a screen approved on the canvas is buildable with what ships. A board that needs a component light lacks says so in its note.
- **Icons come from the app's set** (`defineApp({ icons })`, Lucide by default) or `icons/<name>.svg` drawn with `light new icon`. Never an emoji or a Unicode glyph standing in for one.
- **Colour roles mean one thing each.** `primary` is the one most important action on a screen; `danger`, `success`, `warning` and `info` are states, never decoration. Text uses `--text-color`, `--text-secondary` and `--text-muted`, nothing else.
- **Both schemes.** Light derives the dark side from the theme; look at both. Choose the default scheme (`defineApp({ scheme })`) from where the app is used, not from its category.

## The floor

Every screen meets these. MUST and NEVER are not negotiable; SHOULD needs a reason to break.

- MUST: text contrast of 4.5:1, or 3:1 for text 24 px and up (18.66 px bold). Placeholder and disabled text included where it carries meaning.
- MUST: a visible focus ring on everything focusable (`:focus-visible`), never covered by a sticky bar. NEVER `outline: none` without a replacement.
- MUST: hit targets of 24×24 px at least, 44×44 px on touch. A smaller visual grows its hit area.
- MUST: inputs at 16 px or more on mobile, so the browser does not zoom.
- MUST: every state drawn: empty, loading, error, one item, many items, the longest name. An empty state says what goes there and offers the action that fills it.
- MUST: motion honours `prefers-reduced-motion`. NEVER `transition: all`; name the properties. NEVER animate `top`, `left`, `width` or `height`; animate `transform` and `opacity`.
- SHOULD: body text 65–75 characters a line, never past 80. Body at 16 px or close to it; nothing under 12 px.
- SHOULD: more space above a heading than below it, so it belongs to what follows.
- SHOULD: nested radii concentric (the child's radius is the parent's minus the padding between them).
- SHOULD: numbers that are compared (tables, prices, counters) in tabular figures.
- SHOULD: the browser's own surfaces considered: text selection colour (`canvas.selection`), scrollbars (`canvas.scrollbar-*`), the caret, link underline offset.

## Refused by default

These are what a model draws when nobody decides. Each is refused unless the brief or the project's section asks for it by name; the last group is refused even then.

**Layout**
- The page built of identical cards, each an icon, a heading and two lines. Group by what the content is; vary size by importance.
- A card inside a card. Page sections as floating cards.
- The centred hero over a gradient, with a headline, a subline and two buttons.
- The big-number row: a large figure, a small label, a trend arrow, repeated four times, standing in for the content itself.
- Sparklines, progress rings and pill badges added for texture rather than information.
- Section numbers (01, 02, 03) when the order means nothing.
- A modal for a task that needs neither interruption nor focus.

**Colour**
- A palette of one hue family: all slate, all violet-to-blue, all cream-and-tan, all espresso.
- Purple or violet gradients on white. A gradient wash behind a section as decoration.
- Warm cream (near `#F4F1EA`) with a high-contrast serif and a terracotta accent (near `#D97757`): the current default for "tasteful".
- Near-black (`#0B0B0B`, `#111`) with one acid green or vermilion accent: the current default for "bold".
- A second accent colour when the first one has not been used up.
- Glass and blur as decoration; glowing orbs and blobs behind content.

**Type**
- The platform font as the voice of a page that is meant to have one. The default theme's system stack is right for tools and wrong for a brand.
- Inter, Roboto, Open Sans, Lato or Space Grotesk chosen because nothing else was considered. Pick a face for a reason you can write down.
- Weights 400 against 600 and sizes 1.25× apart: a hierarchy nobody can see. Contrast is 300 against 800, and steps of 2× or more at the top of the scale.
- One word in a headline set in italic, bold or another colour.
- Monospace as a costume for "technical"; it is for code and aligned data.

**Copy and chrome**
- A dot-separated meta line ("A · B · C") as decoration.
- An arrow appended to every link and button.
- Hard offset shadows outside a world that is actually neobrutalist (the `neobrutalist` preset is that world).
- A coloured bar down one side of a rounded box.

**Refused even when asked**
- A small tracked-out uppercase label above a heading (the eyebrow). If the heading needs it, the heading is wrong.
- Gradient text.
- Emoji as icons.
- Text the reader cannot read: below the contrast floor, over a busy image without a scrim, under 12 px.

## Copy

- A button says what happens: "Save changes", "Delete 3 notes", never "Submit" or "OK".
- An error says what happened and what to do next, plainly, without apologising.
- A heading says what the section is, not that it is amazing. No "Unlock", "Elevate", "Seamless", "Supercharge", "Effortless".
- Real content in every draft: names, numbers and sentences from the subject. Lorem ipsum and "Feature one" hide every layout problem.
- With `@lightstart/i18n`, copy lives in `src/locales/`; draw the longest language too.

## Colour from somewhere

A palette chosen from memory is the average palette. Start from something outside the model:

- **A photograph from the subject**: the product, the place, the material. `light design:palette --image <photo>` samples its colours.
- **Palettes people have made and voted on**: COLOURlovers, Color Hunt, Coolors, Adobe Color, Happy Hues. Their sites are made for people, not for scripts: browse them with the owner, or ask the owner to pick one and paste its colours into `light design:palette --colors "#…,#…"`.
- **A generator or a library**: `light design:palette --huemint [--seed <hex>]` (Huemint's public API, free for non-commercial use) or `--lospec <slug>`.

`light design:palette` maps the colours onto the theme's roles (canvas, text, primary, accent, surface, border), measures each against the canvas, adjusts what misses the floor and says so, warns about a palette of one hue family, and prints the fragment to put in the theme; `--scheme dark` maps the dark side. It writes nothing.

However a palette arrives, put most of the screen in the neutrals, spend the strong colour on the one thing that matters, keep the accent absent rather than invented, and run `light design:check`.

## Working a canvas

A canvas is `design/<canvas>/`: a `build.mjs` and the source it reads (`directions.mjs`, `boards.mjs`) write the boards (`*.dc.html`), `canvas.json` and `BOARDS.md`; the CLI then shares repeated styles (`light-design-*.css`) and writes `preview.html`. The full workflow, publishing included, is the `design-canvas` skill: `light design` installs it at `.claude/skills/design-canvas/SKILL.md`, and its source is `node_modules/@lightstart/design/skills/design-canvas.md`. Read it before touching a canvas. In short:

1. **Edit the source only.** The boards, `light-design-*.css`, `canvas.json`, `BOARDS.md` and `preview.html` are outputs; an edit to them is lost at the next build.
2. **Build through the CLI:** `light design:build <canvas>` from the project's root. Never `node build.mjs`: it writes the boards but not `preview.html`, so the owner's preview keeps showing the old boards and a new band seems missing.
3. **Look:** `light design <canvas>` serves the preview; `light design:render <canvas> <board...>` writes `design/renders/<canvas>/<board>.png`. Open the PNGs before calling a screen done.
4. **Check:** `light design:check <canvas> <board...>`, and fix its errors.
5. **Commit the canvas as one change:** its source and its outputs together, and only that canvas. Another agent may be working on another canvas at the same time: build only yours (`light design:build mobile`, not every canvas) and never commit, stash or rebuild another's files.

A band holds the boards of one decision. A note under a board records what the owner must keep: a rule, a state, a difference from the app. A feature that changes a screen changes its band in the same commit.

## Sources

The process and the refused list draw on Anthropic's `frontend-design` skill and Paul Bakaus's Impeccable (both Apache 2.0), the floor on Vercel's Web Interface Guidelines (MIT), and the app rules on OpenAI's frontend guidance.
<!-- light:design end -->

# This project's design

Fill this in at step 1 and keep it current. It is the brief every later screen is checked against, and it wins over the block above.

- **Subject and reader:**
- **Mode:**
- **Direction** (one sentence):
- **Theme:** the preset it starts from, and where the theme object lives.
- **Colour:** each role, and why these colours.
- **Type:** the heading face, the body face, and why.
- **What this project refuses** (specific: "no pill-shaped buttons", "no second accent"):
- **What this project allows** from the refused list, and why:
- **Known gaps:**
