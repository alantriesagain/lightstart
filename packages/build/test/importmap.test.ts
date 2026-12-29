// node-only
/**
 * @file The importmap resolver: exact keys, trailing-slash prefixes, the longest prefix, targets
 * relative to the page, and a bare specifier it does not name.
 */
import { done, eq } from "@lightstart/test/assert.ts";
import { parseImportMap, resolveSpecifier } from "../importmap.ts";

const pageDir = "/project/app";
const map = parseImportMap(
  JSON.stringify({
    imports: {
      "@app/core": "./src/core.js",
      "@app/": "./src/",
      "@app/ui/": "./src/ui/",
      "@lib/": "../../shared/lib/",
      "@remote/": "https://cdn.example.com/lib/",
    },
  }),
);

eq("an exact key", resolveSpecifier(map, "@app/core", pageDir) ?? "", "/project/app/src/core.js");
eq("a prefix key", resolveSpecifier(map, "@app/format.js", pageDir) ?? "", "/project/app/src/format.js");
eq("the longest prefix wins", resolveSpecifier(map, "@app/ui/button.js", pageDir) ?? "", "/project/app/src/ui/button.js");
eq("a target relative to the page", resolveSpecifier({ imports: { "@x": "./a/b.js" } }, "@x", "/p") ?? "", "/p/a/b.js");
eq("a target outside the app", resolveSpecifier(map, "@lib/util.js", pageDir) ?? "", "/shared/lib/util.js");
eq("a specifier the map does not name", resolveSpecifier(map, "react", pageDir) ?? "", "");
eq("a remote target is not a local path", resolveSpecifier(map, "@remote/a.js", pageDir) ?? "", "");
const rooted = { imports: { "@x": "/src/x.js", "@lib/": "/vendor/lib/", "@cdn": "//cdn.example.com/x.js" } };
eq("a target from the site's root", resolveSpecifier(rooted, "@x", "/project/pages", "/project") ?? "", "/project/src/x.js");
eq("a prefix from the site's root", resolveSpecifier(rooted, "@lib/a/b.js", "/project/pages", "/project") ?? "", "/project/vendor/lib/a/b.js");
eq("the page's folder is the root when none is given", resolveSpecifier(rooted, "@x", "/project") ?? "", "/project/src/x.js");
eq("a target on another host is not a local path", resolveSpecifier(rooted, "@cdn", "/project") ?? "", "");
done();
