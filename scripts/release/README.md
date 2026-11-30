# Releasing light

Light's packages run from their TypeScript sources in a checkout. npm gets a staged copy of each one, because node strips no types inside `node_modules`.

| Script | What it does |
|---|---|
| `stage.js` | `stage(packageDir)` writes the package as npm gets it into its `dist/`: every module as JavaScript (types stripped in place, so lines and columns match) with a `.d.ts` beside it, `.ts` specifiers rewritten to `.js`, the runtime assets (CSS, `tags.json`, `locales/`, templates, `cli/`, `bin`, README, LICENSE), and a `package.json` whose exports name `{ types, default }`, without its scripts and devDependencies. Tests, fixtures, demos, benchmarks, probes and scripts are left out. |
| `pack.js` | Stages every public package and runs `pnpm pack` in each `dist/`, so `workspace:*` becomes the version; the tarballs land in `.release/` (ignored). It fails if a packed `package.json` still names `workspace:`. `node scripts/release/pack.js <dir>` packs one package; a package's `npm run pack` does that for itself. |
| `rehearse.js` | Packs everything, makes a fresh app with `light new web --npm`, points its `@lightstart/*` dependencies at the tarballs, installs offline, and runs `light serve` (fetching `/`), `light build`, `light check`, `light typecheck` and `light test` in it. It stops at the first failure and names it. |

From the repository root:

```bash
npm run release:pack       # tarballs in .release/
npm run release:rehearse   # a fresh app installed from them, served, built, checked and tested
```

Every public package carries `publishConfig.access: "public"`, a LICENSE and `engines.node >= 22.13.0`, the first node with both `stripTypeScriptTypes` and `node:sqlite`. The native packages (`kernel`, `lib`, `native`, `plugins`, `pty`, `tui`, `tui-markdown`, `workspace`) stay private: a native or terminal app builds from a checkout until their C parts ship prebuilt.

Publishing is the last step and is done by hand once the rehearsal passes: `pnpm publish` in each package's staged `dist/`, under the `@lightstart` npm scope.
