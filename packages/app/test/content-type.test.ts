// node-only
/** @file The content type of a built file follows its extension, and a name every object inherits is not an extension. */

import { done, eq } from "@lightstart/test/assert.ts";
import { contentTypeOf } from "../content-type.ts";

eq("the extension's case does not matter", contentTypeOf("/assets/app.JS"), "text/javascript; charset=utf-8");
eq("an extension alone is enough", contentTypeOf(".woff2"), "font/woff2");
eq("an extension that is not known is plain bytes", contentTypeOf("/data.bin"), "application/octet-stream");
eq("so is one that every object inherits", contentTypeOf("/notes.constructor"), "application/octet-stream");

done();
