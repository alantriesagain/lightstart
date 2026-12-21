# Releasing light

Light's packages run from their TypeScript sources in a checkout. A release stages a copy of each one, because node strips no types inside `node_modules`. Releases are GitHub release assets, not npm packages: every public package's tarball is attached to the release tagged `v<version>`, and apps depend on them by URL, e.g. `https://github.com/alantriesagain/lightstart/releases/download/v0.1.0/lightstart-light-0.1.0.tgz`.

| Script | What it does |
|---|---|
| `stage.js` | `stage(packageDir)` writes the package as released into its `dist/`: every module as JavaScript (types stripped in place, so lines and columns match) with a `.d.ts` beside it, `.ts` specifiers rewritten to `.js`, the runtime assets (CSS, `tags.json`, `locales/`, templates, `cli/`, `bin`, README, LICENSE), and a `package.json` whose exports name `{ types, default }`, without its scripts and devDependencies. Tests, fixtures, demos, benchmarks, probes and scripts are left out. |
| `pack.js` | Stages every public package and runs `pnpm pack` in each `dist/`, so `workspace:*` becomes the version; the tarballs land in `.release/` (ignored). It fails if a packed `package.json` still names `workspace:`. With `--base-url <url>` it rewrites every `@lightstart/*` entry in `dependencies`, `peerDependencies` and `optionalDependencies` to `<url>/<that package's tarball>` (a trailing `/` is tolerated); `--release` does the same with `https://github.com/alantriesagain/lightstart/releases/download/v<version>`, where `<version>` must be the one version all public packages share. In URL mode it also fails if a packed manifest still names an `@lightstart/*` dependency that is not a URL or depends on a private (unpacked) package. Third-party dependencies stay as they are. `node scripts/release/pack.js <dir>` packs one package; a package's `npm run pack` does that for itself. |
| `rehearse.js` | Packs everything, makes a fresh app with `light new web --npm`, points its `@lightstart/*` dependencies at the tarballs, installs offline, and runs `light serve` (fetching `/`), `light build`, `light check`, `light typecheck` and `light test` in it. By default it uses `file:` tarballs plus pnpm overrides; with `--urls` it serves `.release/` on a local HTTP server, packs with that server as `--base-url`, sets the app's `@lightstart/*` dependencies to those URLs with no overrides, and installs from them (allowing the npm registry for third-party packages). It stops at the first failure and names it. |

From the repository root:

```bash
npm run release:pack          # tarballs in .release/
npm run release:pack:github   # tarballs whose @lightstart/* dependencies point at the GitHub release URLs
npm run release:rehearse      # a fresh app installed from file: tarballs, served, built, checked and tested
npm run release:rehearse:urls # the same, resolving transitive dependencies only through release URLs
```

Every public package carries `publishConfig.access: "public"`, a LICENSE and `engines.node >= 22.13.0`, the first node with both `stripTypeScriptTypes` and `node:sqlite`. The native packages (`kernel`, `native`, `plugins`, `pty`, `tui`, `tui-markdown`, `workspace`) stay private: a native or terminal app builds from a checkout until their C parts ship prebuilt. `lib` is public: importing it loads no native code. Its crash calls (`installCrash`, `noteCrash`, `triggerCrash`) exist only in a native build; under node only a test that preloads `native/crash-node.mjs` has them.

Publishing is the last step and is done by hand once the rehearsal passes: pack with `npm run release:pack:github`, then create the release and attach the tarballs with `gh release create v<version> .release/*.tgz`. Do not publish to npm.
