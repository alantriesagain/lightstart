# @lightstart/create

The generator behind `light new`: a project of a named kind, with light's commands, layout and conventions already in place. It copies a kind's template, writes the `package.json`, links light's packages from a checkout, and runs the install. A kind that compiles with scriptc needs scriptc's own install step, which puts its native compiler in place: install scripts stay off for everything else, and the generator runs that one (`pnpm rebuild scriptc --config.ignore-scripts=false`, or npm's) when the compiler does not answer after the install. Node-only, TypeScript with no build step.

```bash
light new                          # list the kinds, one line each
light new web my-app               # a web app on @lightstart/app, JavaScript with JSDoc
light new web my-app --ts          # the same app in TypeScript
light new web my-app --dir sites/my-app
light new package my-package --no-install
```

`light new <kind> <name> [--dir <path>] [--light <path>] [--npm] [--pm pnpm|npm] [--ts] [--no-install] [--force]`

Inside an app made by `light new web` or `light new tui`, the first word may instead be a piece: `light new model|view|controller|icon <name> [options]`. It writes into the app in the app's language (JavaScript with JSDoc, or TypeScript) and host (web or tui), refusing a file that already exists and, for an icon, a name that is not lower-case kebab-case.

```bash
light new model note2 --fields "title:string,done:boolean"
light new controller notes2 --model note2
light new view note-list
light new icon brand-mark
```

| Piece | Writes | Options |
|---|---|---|
| `model` | `src/models/<name>.js` or `.ts`: `defineModel` with `T` fields and the row type | `--fields "name:type,..."` |
| `controller` | `src/controllers/<name>.js` or `.ts`: a `Controller` subclass, following a model with `liveRows` | `--model <model>` |
| `view` | `src/views/<tag>.js` or `.ts`: a `View` subclass registering its tag (the tag needs a hyphen) | |
| `icon` | `icons/<name>.svg`: an app icon at 24×24, stroked in `currentColor`, ready to edit | |

A field is `name:type`, where type is `string`, `boolean`, `number`, `array` or `object`. A `!` after the type makes it required (`title:string!`); `?` or nothing makes it optional with a default (`""`, `false`, `0`, `[]`, `{}`). The model's id is written by the model, so a field cannot be named `id`.

| Option | Default | What |
|---|---|---|
| `kind` | | `web`, `tui`, `desktop` or `package` |
| `name` | | The package name, and the folder when `--dir` is not given |
| `--dir` | `./<name>` | The folder to write |
| `--light` | the checkout the generator runs from | The light checkout that holds `packages/light` |
| `--npm` | off | Write semver ranges of the packages' current versions instead of linking; the packages may not be published yet, so the install may fail |
| `--ts` | off | A web app in TypeScript; without it the app is JavaScript typed with JSDoc |
| `--pm` | `pnpm`, or `npm` with `--npm` | The package manager |
| `--no-install` | install | Do not run the install |
| `--force` | off | Write into a folder that is not empty |

## Kinds

| Kind | What it starts | Its scripts |
|---|---|---|
| `web` | A web app on `@lightstart/app` in JavaScript with JSDoc (`--ts` for TypeScript): a model, a controller, views and routes | `light serve --watch`, `light build`, `light test`, `light check`, `light lint`, `light typecheck`, `light verify` |
| `tui` | A terminal app on `@lightstart/app`: a model, a controller and views, compiled by `scriptc` | `light run`, `light test`, `light build`, `light check`, `light lint`, `light typecheck`, `light verify` |
| `desktop` | A page in light's desktop shell with a native backend | `light desktop run`, `light desktop build`, node's test runner, `light check`, `light lint`, `light typecheck`, `light verify` |
| `package` | A light package with modules, tests and a README | node's test runner, `tsc`, `light check`, `light lint`, `light verify`, the pack script |

The `web` and `tui` kinds start on [`@lightstart/app`](../app/README.md): the project's `src/app.ts` names the host, its `src/models/`, `src/controllers/` and `src/views/` folders are the app, and light generates the wiring into `.light/`. Their own `AGENTS.md` explains the folders and the scripts.

Every kind gets `eslint.config.js`, which re-exports light's recommended config (and its TypeScript one, where the project is TypeScript) with the generated and build folders ignored, a `tsconfig.json` covering what `light typecheck` reads, and the `lint`, `typecheck` and `verify` scripts beside `check` and `test`.

A web app is JavaScript typed with JSDoc by default (`--ts` writes TypeScript); the other kinds are TypeScript with erasable syntax, as light's own packages are, so what `scriptc` compiles in one kind reads the same in another. Each kind is a template folder under `templates/`; a web template keeps its shared files and a `js/` and `ts/` folder for the code each language writes.

## Where light comes from

Light's packages are not on npm yet. The generator links a checkout: the one it runs from (`packages/create/../..` holding `packages/light`), or the one `--light <path>` names. The link is relative to the new project's folder when the two share a folder below the root (`~/Projects/app` beside `~/Projects/light`), so they can move together; otherwise (a project in `/tmp`) it is absolute.

| Mode | package.json |
|---|---|
| `link` (pnpm, default) | `"@lightstart/light": "link:../light/packages/light"` |
| `file` (`--pm npm`) | `"@lightstart/light": "file:../light/packages/light"` |
| `npm` (`--npm`) | `"@lightstart/light": "^0.1.0"` |

Every package a linked package depends on from the same checkout is added too, so an outside project can resolve light's workspace dependencies: `@lightstart/components` brings `@lightstart/markdown` and `@lightstart/highlight`, `@lightstart/dev` brings `@lightstart/cli` and `@lightstart/server`. Light's tooling (`@lightstart/cli`, `@lightstart/create`, `@lightstart/dev`, `@lightstart/build`, `@lightstart/test`) is always a devDependency, even when a runtime package depends on one: a project needs it to build and test, never to run.

## Templates

A kind is a folder `templates/<kind>/` plus an entry in `kinds.ts` (its name, description, light packages, scripts and devDependencies). The generator writes `package.json` from the table.

A file is copied with `__NAME__` and `__TITLE__` replaced. A `.tpl` suffix is dropped, so no template's `package.json` or `AGENTS.md` acts as a real one inside this repository.

## Tests

`packages/create/test/*.test.ts` are plain node scripts on `@lightstart/test/assert.ts`; each starts `// node-only`. They cover tokens and `.tpl` names, the kind table, the three install modes and their dependency closure, a non-empty target, and an end-to-end `light new web` with an install, a build and a served page.

The piece test scaffolds a JavaScript web app, a TypeScript web app and a tui app, writes a model, a controller, a view and an icon into each, then runs the app's `check` and `typecheck` and sees a second piece of the same name and an invalid icon name refused.

```bash
light test @lightstart/create
```
