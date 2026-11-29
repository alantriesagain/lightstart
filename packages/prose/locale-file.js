/**
 * A content file's name, split into its slug, its optional locale and its
 * extension, the way `@lightstart/content` reads a folder: `<slug>.md` is a
 * record, `<slug>.<locale>.md` its translation.
 */

const LOCALE = /^[a-z]{2}(?:-[A-Za-z]{2,4})?$/;
const FILE = /^(.*)\.(md|json)$/;

/** @typedef {"md" | "json"} RecordFormat */

/**
 * @param {string | undefined} format a model's `$format`
 * @returns {".json" | ".md"}
 */
export const recordExt = (format) => (format === "json" ? ".json" : ".md");

/**
 * @param {string} name a file name inside `content/<model>/`
 * @param {string | undefined} format a model's `$format`
 * @returns {boolean}
 */
export const isRecordFile = (name, format) => name.endsWith(recordExt(format)) && !name.startsWith("_") && name !== "facets.json" && !isTranslation(name);

/**
 * @param {string} name
 * @returns {{ stem: string, locale: string | null, ext: RecordFormat } | null}
 */
export const parseLocaleName = (name) => {
  const match = FILE.exec(name);
  if (match === null) return null;
  const stem = match[1] ?? "";
  /** @type {RecordFormat} */
  const ext = match[2] === "json" ? "json" : "md";
  const dot = stem.lastIndexOf(".");
  if (dot > 0) {
    const maybe = stem.slice(dot + 1);
    if (LOCALE.test(maybe)) return { stem: stem.slice(0, dot), locale: maybe, ext };
  }
  return { stem, locale: null, ext };
};

/** @type {(name: string) => boolean} */
export const isTranslation = (name) => parseLocaleName(name)?.locale != null;

/** @type {(name: string) => string | null} */
export const localeOfFile = (name) => parseLocaleName(name.split("/").pop() ?? name)?.locale ?? null;

/** @type {(name: string) => string} */
export const stripLocale = (name) => {
  const parsed = parseLocaleName(name);
  if (parsed === null) return name;
  return `${parsed.stem}.${parsed.ext}`;
};

/**
 * The translation file a record's file names for a locale.
 * @param {string} file
 * @param {string} locale
 * @returns {string}
 */
export const localeVariant = (file, locale) => {
  const slash = file.lastIndexOf("/");
  const dir = slash < 0 ? "" : file.slice(0, slash + 1);
  const name = file.slice(slash + 1);
  const parsed = parseLocaleName(name);
  if (parsed === null) return file;
  return `${dir}${parsed.stem}.${locale}.${parsed.ext}`;
};
