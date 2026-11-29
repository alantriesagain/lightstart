# @lightstart/prose

A prose linter for content. It holds the text of a project's content files and its UI copy to a style the way `light check` holds code to conventions: rules over words and sentences, rules over a record and over the whole corpus, a score that ranks what to rewrite, plain statistics, and a writing brief handed to whoever writes next.

## What it lints

- Every `content/<model>/*.md` or `*.json` record and its `<slug>.<locale>.md` (or `.json`) translation files, a JSON record's `body` field read as markdown like a markdown record's body: the fields a model declares `$prose` (else its `$localized` minus `name` and `title`, plus `body`), or `light.prose.fields.<dir>` for a directory with no model. A string under four words is a label: word rules apply, sentence rules do not.
- The string values of `src/locales/<locale>.js` or `.ts`, each keyed by its dotted path.
- The markdown documents `light.prose.docs` names (a project's README, a design note), each read as the words a reader sees: fenced code blocks, code spans, link targets and markup are dropped. A document is linted with the `base` style alone (with the project's `levels` and `vocab`), never with the project's content rules, and is not part of the corpus, the score or the translation queue.

A record's language is its file's: the canonical file is the default locale, a translation file is its own.

## Rules and styles

A style is an array of rules. A rule carries Vale's fields plus `id`, `examples` and a `where` clause:

```js
{
  id: "example/creator-vocabulary",
  extends: "existence",
  tokens: ["gimbals?", "drones?", "b-roll"],
  exceptions: ["framed"],
  where: [
    { models: ["event"], level: "suggestion" },
    { fields: ["pros", "cons"], level: "error" },
    { fields: ["description"], level: "warning" },
  ],
  message: "Creator-era word: \"%s\". Say what the visit is like.",
  examples: { flag: ["Drone-friendly open viewpoint"], pass: ["Wide city beach framed by the peaks."] },
}
```

Rule types: `existence` (tokens as regex sources, `ignorecase` on by default, `nonword` drops the word boundaries, `exceptions` unmatch), `substitution` (`swap`), `repetition` (a doubled word), `length` (`unit: "sentence"` per sentence, else the whole field, `min`/`max` words, `scale` per language), `template` (a field that matches one of `patterns`, with `{{field}}` filled from the record, or a record missing what `requires` names: a stub), `specificity` (no number, time, price, direction or proper noun in the fields), `repetition-across` (a phrase in more than `share` of a model's records, plus declared `families`, minus `exempt`), `untranslated` (a translation file field equal to the source). The first `where` clause that matches decides the level; a rule with none applies everywhere. A corpus rule (`template`, `specificity`, `repetition-across`, `untranslated`) takes `skip: { <field>: [values] }`: a record whose own field holds one of them is not checked, nor are its translation files.

Levels: `suggestion`, `warning`, `error`. `light prose` exits 1 on errors only. `base` is the style every project starts from (dashes, contrast framings, hedges, filler, marketing tells, second-person hype, exclamation marks, "Let's", a doubled word, sentences over 35 words, an untranslated field). A project adds `prose/<name>.js` and names it.

## Config

Prose is a project gate like `light check`, so its configuration sits beside `light.check` in `package.json`:

```json
"light": {
  "prose": {
    "styles": ["base", "example"],
    "vocab": { "accept": [], "reject": ["vibecoded"] },
    "fields": { "notification": ["body"] },
    "docs": ["README.md", "design/**/README.md"],
    "levels": { "base/soft-tell": "off" },
    "pending": ["off-season"]
  }
}
```

`docs` lists markdown paths, or globs with a directory before the first wildcard; an entry that matches no file is reported as a warning and does not fail the run. `vocab.reject` is a one-line ban; `vocab.accept` silences a token; `levels` overrides a rule or turns it off; `pending` names records a template rule scores but does not block. A project's models come from `src/models/`: a model's `$prose` names its fields, else its `$localized` minus its names plus `body`.

## Commands

```bash
light prose [paths]              # findings with file:line:col; exit 1 on errors
light prose --all [name...]      # every workspace member that declares the package
light prose --score [--top 20]   # records worst first; never a gate
light prose --stats --model place | --record <slug>
light prose --guide [--lang es]  # the style as a one-page writing brief, in one language's voice
light prose --json               # any of the above as data
light prose --queue es           # per model: translated, stale, stub, missing
light prose --stubs es           # a translation file with the source text for every missing or stale record
light prose --translate es [--model place] [--limit 10|all] [--slug s] [--concurrency 2] [--ai-model m]
light prose --translate es --target locales   # the keys src/locales/es.js lacks against the default locale's file
```

`--translate` sends one request per record through an OpenAI-compatible endpoint named in `PROSE_PROVIDER_URL` (and `PROSE_PROVIDER_KEY`), with the brief as the system message. The answer is restricted to the declared fields in the source's shape, linted in the target language, sent back once with the findings, and written through the stub writer; a file that still fails is left on disk with its findings and the run exits 1. Nothing is committed.

## Languages and voice

The engine knows English, Portuguese and Spanish: stopwords, anchors and abbreviations in `tokenizer.js` and `corpus.js`, the tell lists in `styles/base/`, each token list carrying its three languages side by side, and `forLang` falling back from `pt-BR` to `pt` to `en`. A rule scoped `where: { lang }` runs in one language only (`base/voseo`, `base/spain-only`); the rest run in every language and a project's `scale: { pt: 1.15 }` stretches a length band for a language that runs longer.

A style module may export `voice` beside `rules`: per language, `person`, `register`, `rules` (judgement rather than regex), `avoid`, `glossary` (words that stay as they are) and `references` (the `model/slug` of records that sound right). `styles/base/voice.js` is the workspace voice; a project's `prose/voice.js` is merged over it per language, scalars replaced and lists appended. `--guide --lang` renders the brief from it, with the reference records' text in the source language beside their translation, and `--translate` sends that brief as the system message.

## Translating

The queue compares each canonical record with its translation file: no file is `missing`, a file whose translatable fields still equal the source is a `stub`, a file whose `sourceUpdatedAt` is older than the record's `updatedAt` is `stale`. `--stubs` writes the missing and the stale with the source text; `--translate` sends the answer contract through the provider named above. The file stays in `content/<model>/<slug>.<locale>.<ext>`, beside its record, in the same frontmatter or JSON shape.

## The score

`min(30, 10·errors + 3·warnings) + template (20 stub, 8 thin) + length distance (0..25) + specificity (25, 12, 0)`, capped at 100. It ranks the rewrite queue and nothing else: publish reads levels, the number is stored nowhere, and a sentence with a time in it is not better than one that needed none.

## The gate

A project refuses a record before it is written by calling the same rules: `lintRecordData({ model, data, fields, rules, config })` answers the text and template findings for a record not yet on disk.

## Where the words come from

The engine (`engine.js`, `tokenizer.js`) is pure and browser-safe. `extract/markdown.js` flattens a body under an offset map; `parse/model.js` reads frontmatter and JSON with the raw offset of every prose value; `extract/locale.js` imports a locale module and finds each literal in its source. `project.js` walks a project through light's checker context (`@lightstart/light/check/context.js`); `corpus.js`, `stats.js` and `score.js` work over the records it collects.
