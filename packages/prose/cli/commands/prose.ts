/**
 * @file `light prose`: lint a project's content and UI copy against its
 * style. Errors fail like `light check`; `--score`, `--stats` and `--guide`
 * read the same records without gating.
 */

import { defineCommand } from "@lightstart/cli";
import { dirname, resolve } from "node:path";
import { findWorkspaceRoot, readPackageJson, walkFiles } from "@lightstart/cli/node";
import type { ContentRecord } from "../../project.js";

type Completer = (options: { system: string; prompt: string }) => Promise<string>;

interface Provider {
  id: string;
  baseUrl: string;
  key: string;
}

const providerOf = (): Provider | null => {
  const baseUrl = process.env["PROSE_PROVIDER_URL"];
  if (!baseUrl) return null;
  return { id: "env", baseUrl: baseUrl.replace(/\/+$/, ""), key: process.env["PROSE_PROVIDER_KEY"] ?? "" };
};

const completeWith =
  (provider: Provider, model: string): Completer =>
  async ({ system, prompt }) => {
    const response = await fetch(`${provider.baseUrl}/chat/completions`, {
      method: "POST",
      headers: { "content-type": "application/json", ...(provider.key ? { authorization: `Bearer ${provider.key}` } : {}) },
      body: JSON.stringify({ model, messages: [{ role: "system", content: system }, { role: "user", content: prompt }] }),
    });
    if (!response.ok) throw new Error(`${provider.id} answered ${String(response.status)}`);
    const body = (await response.json()) as { choices?: Array<{ message?: { content?: unknown } }> };
    const text = body.choices?.[0]?.message?.content;
    return typeof text === "string" ? text : "";
  };

const membersDeclaringProse = (root: string): Array<{ label: string; dir: string }> => {
  const members: Array<{ label: string; dir: string }> = [];
  for (const file of walkFiles(root, { extensions: [".json"], prune: (name) => name === "node_modules" || name.startsWith(".") || name === "dist" || name === "build" })) {
    if (file.split("/").pop() !== "package.json") continue;
    const dir = dirname(file);
    if (resolve(dir) === resolve(root)) continue;
    const pkg = readPackageJson(dir);
    if (!pkg) continue;
    const deps = { ...(pkg.dependencies as Record<string, string> | undefined), ...(pkg.devDependencies as Record<string, string> | undefined) };
    if (!deps["@lightstart/prose"]) continue;
    members.push({ label: typeof pkg.name === "string" ? pkg.name : dir, dir });
  }
  return members;
};

export default defineCommand({
  description: "Lint a project's content prose against its style: errors fail, warnings report; --score ranks the rewrite queue, --stats prints what the corpus reuses, --guide prints the writing brief; --queue, --stubs and --translate drive a locale's translations",
  usage: "light prose [paths...] [--score] [--stats] [--guide [--lang <l>]] [--json] [--model <m>] [--record <slug>] [--lang <l>] [--top <n>] | light prose --queue <l> | --stubs <l> | --translate <l> [--target content|locales] [--limit <n>|all] [--slug <s>] [--concurrency <n>] [--ai-model <m>] | light prose --all [name...]",
  args: {
    paths: { positional: true, rest: true, description: "Files to lint (default: every record, locale and doc in light.prose.docs); with --all, the members to run" },
    all: { flag: true, description: "Run every workspace member that declares @lightstart/prose; passes when none has an error" },
    score: { flag: true, description: "Rank the records worst first (never a gate; always exits 0)" },
    stats: { flag: true, description: "Print the reuse and length tables for a model, or one record with --record" },
    guide: { flag: true, description: "Print the active style as a one-page writing brief" },
    json: { flag: true, description: "Output as JSON" },
    model: { description: "Restrict --score and --stats to one model" },
    record: { description: "With --stats, one record's slug" },
    lang: { description: "Restrict to one language" },
    top: { description: "How many rows --score prints (default 30)" },
    queue: { description: "A locale: what is translated, stale, a stub or missing, per model" },
    stubs: { description: "A locale: write a translation file with the source text for every missing or stale record" },
    translate: { description: "A locale: translate the queue's next slice through PROSE_PROVIDER_URL" },
    target: { description: "With --translate: content (default) or locales (the project's src/locales/<l> file)" },
    limit: { description: "With --translate: how many records this run takes (default 10, or all)" },
    slug: { description: "With --translate: one record" },
    concurrency: { description: "With --translate: requests in flight (default 2)" },
    "ai-model": { description: "With --translate: the model the provider runs (default PROSE_MODEL or gpt-4o-mini)" },
    "dry-run": { flag: true, description: "With --stubs: list what would be written" },
  },
  async run(ctx, args) {
    const { formatFinding, formatSummary, runProse } = await import("../../run.js");

    if (args.all) {
      const repoRoot = findWorkspaceRoot(ctx.projectDir ?? process.cwd());
      if (!repoRoot) {
        ctx.log.error("No pnpm-workspace.yaml at or above this directory, so there is no workspace to lint");
        return 1;
      }
      const started = Date.now();
      const members = membersDeclaringProse(repoRoot).filter((member) => !args.paths.length || args.paths.includes(member.label));
      if (!members.length) {
        ctx.log.log("No workspace member declares @lightstart/prose; nothing to lint");
        return 0;
      }
      let failed = 0;
      const all: Array<{ member: string; findings: unknown[] }> = [];
      for (const member of members) {
        const t0 = Date.now();
        const result = await runProse({ projectDir: member.dir });
        const errors = result.findings.filter((f) => f.level === "error");
        const warnings = result.findings.filter((f) => f.level === "warning");
        all.push({ member: member.label, findings: result.findings });
        if (errors.length) failed++;
        const mark = errors.length ? "✗" : warnings.length ? "!" : "✓";
        ctx.log.log(`  ${mark} ${member.label.padEnd(34)} ${errors.length} error(s), ${warnings.length} warning(s), ${result.records.length} records (${((Date.now() - t0) / 1000).toFixed(1)}s)`);
        for (const w of result.warnings) ctx.log.warn(`      ${w}`);
        for (const f of errors.slice(0, 10)) ctx.log.error(`      ${formatFinding(f)}`);
        if (errors.length > 10) ctx.log.error(`      … ${errors.length - 10} more`);
      }
      if (args.json) ctx.log.log(JSON.stringify(all, null, 2));
      ctx.log.log("");
      if (!failed) {
        ctx.log.log(`✓ ${members.length} member(s) have no prose errors (${((Date.now() - started) / 1000).toFixed(1)}s)`);
        return 0;
      }
      ctx.log.error(`✗ ${failed} of ${members.length} member(s) have prose errors`);
      return 1;
    }

    const projectDir = ctx.projectDir ?? process.cwd();
    const started = Date.now();
    const only = args.paths.length ? args.paths.map((p: string) => p.replace(/^\.\//, "")) : null;
    const result = await runProse({ projectDir, only });
    for (const w of result.warnings) ctx.log.warn(`[prose] ${w}`);
    const pkgName = String(result.context.pkg.name ?? "this app");

    const i18n = result.context.config.i18n as { defaultLocale?: string; locales?: string[] } | undefined;
    const defaultLocale = String(i18n?.defaultLocale ?? "en");
    const knownLocales = i18n?.locales ?? [defaultLocale];
    const localeArg = (value: unknown, flag: string): string | null => {
      const locale = String(value);
      if (!knownLocales.includes(locale)) {
        ctx.log.error(`--${flag} ${locale}: not in light.i18n.locales (${knownLocales.join(", ")})`);
        return null;
      }
      return locale;
    };

    if (args.guide) {
      const { renderGuide } = await import("../../styles/guide.js");
      const { computeStats } = await import("../../stats.js");
      const { referencesFor } = await import("../../translate/translate.js");
      const lang = String(args.lang ?? defaultLocale);
      const stats = computeStats(result.records).models.filter((m) => m.lang === lang && (!args.model || m.model === args.model));
      const references = referencesFor(result.records, result.voice[lang], lang, defaultLocale);
      ctx.log.log(renderGuide({ rules: result.rules, stats, voice: result.voice[lang], lang, defaultLocale, references, appName: pkgName }));
      return 0;
    }

    if (args.queue || args.stubs || args.translate) {
      const { queue, formatQueue, localizedFieldsOf } = await import("../../translate/queue.js");
      const locale = localeArg(args.queue ?? args.stubs ?? args.translate, args.queue ? "queue" : args.stubs ? "stubs" : "translate");
      if (!locale) return 1;
      if (locale === defaultLocale) {
        ctx.log.error(`${locale} is the default locale; its files are the source`);
        return 1;
      }
      const fieldsOf = localizedFieldsOf(result.context, result.schemas);
      const rows = queue(result.records, { locale, defaultLocale, model: args.model ?? null, fieldsOf });
      const byFile = new Map<string, ContentRecord>(result.records.map((r) => [r.file, r]));

      if (args.queue) {
        if (args.json) ctx.log.log(JSON.stringify(rows, null, 2));
        else for (const line of formatQueue(rows)) ctx.log.log(line);
        return 0;
      }

      if (args.stubs) {
        const { writeStubs } = await import("../../translate/stubs.js");
        const written = await writeStubs(projectDir, rows, byFile, { locale, dry: Boolean(args["dry-run"]) });
        for (const row of written) ctx.log.log(`  ${args["dry-run"] ? "would write" : "wrote"} ${row.target} (${row.status})`);
        ctx.log.log(written.length ? `${written.length} stub(s); translate them, then light prose refuses any left in ${defaultLocale}` : `nothing missing or stale for ${locale}`);
        return 0;
      }

      const provider = providerOf();
      if (!provider) {
        ctx.log.error("No provider configured. Set PROSE_PROVIDER_URL (and PROSE_PROVIDER_KEY) to an OpenAI-compatible endpoint, or use --stubs and translate by hand.");
        return 1;
      }
      const model = String(args["ai-model"] ?? process.env["PROSE_MODEL"] ?? "gpt-4o-mini");
      const complete = completeWith(provider, model);
      const { renderGuide } = await import("../../styles/guide.js");
      const { computeStats } = await import("../../stats.js");
      const { translateRows, translateLocaleTree, serializeLocale } = await import("../../translate/translate.js");
      const stats = computeStats(result.records).models.filter((m) => m.lang === locale);
      const voice = result.voice[locale];

      if (args.target === "locales") {
        const { pathToFileURL } = await import("node:url");
        const { existsSync } = await import("node:fs");
        const { writeFile } = await import("node:fs/promises");
        const sourceFile = resolve(projectDir, "src", "locales", `${defaultLocale}.js`);
        const targetFile = resolve(projectDir, "src", "locales", `${locale}.js`);
        if (!existsSync(sourceFile)) {
          ctx.log.error(`no src/locales/${defaultLocale}.js to translate from`);
          return 1;
        }
        const source = ((await import(`${pathToFileURL(sourceFile).href}?t=${String(Date.now())}`)) as { default: Record<string, unknown> }).default;
        const target = existsSync(targetFile) ? ((await import(`${pathToFileURL(targetFile).href}?t=${String(Date.now())}`)) as { default: Record<string, unknown> }).default : { locale };
        const brief = renderGuide({ rules: result.rules, stats: [], voice, lang: locale, defaultLocale, references: [], appName: pkgName });
        const out = await translateLocaleTree({ source, target, locale, defaultLocale, brief, complete });
        await writeFile(targetFile, serializeLocale(out.tree), "utf8");
        ctx.log.log(`src/locales/${locale}.js: ${out.translated} of ${out.missing.length} missing key(s) translated${out.rejected.length ? `; still missing: ${out.rejected.join(", ")}` : ""}`);
        return out.rejected.length ? 1 : 0;
      }

      let slice = rows.filter((r) => r.status !== "translated");
      if (args.slug) slice = rows.filter((r) => r.slug === args.slug);
      const limit = args.limit === "all" ? slice.length : Number(args.limit ?? 10);
      slice = slice.slice(0, limit);
      if (!slice.length) {
        ctx.log.log(`nothing to translate for ${locale}${args.slug ? ` (${args.slug})` : ""}`);
        return 0;
      }
      ctx.log.log(`translating ${slice.length} record(s) to ${locale} through ${provider.id} (${model})`);
      const results = await translateRows({
        projectDir,
        rows: slice,
        byFile,
        records: result.records,
        locale,
        defaultLocale,
        rules: result.rules,
        voice,
        stats,
        appName: pkgName,
        complete,
        concurrency: Number(args.concurrency ?? 2),
        onDone: (row, r) => {
          const mark = !r.written ? "✗" : r.findings.length ? "!" : "✓";
          ctx.log.log(`  ${mark} ${row.target}${r.attempts > 1 ? ` (${r.attempts} attempts)` : ""}`);
          if (r.error) ctx.log.error(`      ${r.error}`);
          for (const f of r.findings) ctx.log.warn(`      ${f.field}: ${f.message}`);
        },
      });
      const failed = results.filter((r) => !r.written || r.findings.length).length;
      ctx.log.log("");
      const after = await runProse({ projectDir });
      for (const line of formatQueue(queue(after.records, { locale, defaultLocale, model: args.model ?? null, fieldsOf: localizedFieldsOf(after.context, after.schemas) }))) ctx.log.log(line);
      return failed ? 1 : 0;
    }

    if (args.stats) {
      const { computeStats, formatStats } = await import("../../stats.js");
      const stats = computeStats(result.records);
      if (args.json) {
        ctx.log.log(JSON.stringify(args.record ? stats.records.filter((r) => r.slug === args.record) : stats.models.filter((m) => !args.model || m.model === args.model), null, 2));
        return 0;
      }
      for (const line of formatStats(stats, { model: args.model, record: args.record, lang: args.lang })) ctx.log.log(line);
      return 0;
    }

    if (args.score) {
      const { rank, formatScores } = await import("../../score.js");
      const ranked = rank(result.records, result.findings, result.rules).filter((r) => (!args.model || r.model === args.model) && (!args.lang || r.lang === args.lang));
      if (args.json) {
        ctx.log.log(JSON.stringify(ranked.map(({ fields: _fields, ...rest }) => rest), null, 2));
        return 0;
      }
      for (const line of formatScores(ranked, { top: args.top ? Number(args.top) : 30 })) ctx.log.log(line);
      return 0;
    }

    const findings = args.lang ? result.findings.filter((f) => f.lang === args.lang) : result.findings;
    if (args.json) {
      ctx.log.log(JSON.stringify({ findings, records: result.records.length }, null, 2));
      return findings.some((f) => f.level === "error") ? 1 : 0;
    }
    for (const f of findings)
      if (f.level === "error") ctx.log.error(formatFinding(f));
      else if (f.level === "warning") ctx.log.warn(formatFinding(f));
      else ctx.log.log(formatFinding(f));
    ctx.log.log(formatSummary(findings, { records: result.records.length, durationMs: Date.now() - started }));
    return findings.some((f) => f.level === "error") ? 1 : 0;
  },
});
