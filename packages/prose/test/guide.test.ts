/** @file The writing brief: voice, glossary, references and what not to do. */

import { done, ok } from "@lightstart/test/assert.ts";
import { renderGuide } from "../styles/guide.js";
import base from "../styles/base/index.js";

const voice = base.voice?.es;
const text = renderGuide({
  rules: base.rules,
  voice: {
    person: voice?.person,
    register: voice?.register,
    rules: voice?.rules,
    avoid: voice?.avoid,
    glossary: ["roda", "samba"],
    references: ["place/bip"],
  },
  lang: "es",
  references: [{ model: "place", slug: "bip", source: { description: "One narrow room." }, target: { description: "Una sala angosta." } }],
  appName: "example-app",
});
ok("the brief names the app and language", /^Writing for example-app in es/.test(text));
ok("the brief speaks the language's voice", /Second person: tú/.test(text));
ok("the brief names what to avoid", /Never: vosotros/.test(text));
ok("the brief names the glossary", /roda, samba/.test(text));
ok("the brief shows a reference in both languages", /en: "One narrow room\."\n\s+es: "Una sala angosta\."/.test(text));
ok("the brief names the em dash rule", /Em dash\./.test(text));
ok("the untranslated rule is a check, not writing advice", !/stub nobody has translated/.test(text));
done();
