/**
 * @file `serve:file-changed`: regenerate the admin app when a file that can
 * change it changes: the project's `src/` (its `src/admin` config), this
 * package's own `app/` (watched under `admin-app`), or a tool's file any
 * watched folder reports. Generated folders and the project's content,
 * icons and public files cannot change it.
 */

import type { CommandContext } from "@lightstart/cli";
import type { ServeFileChangedPayload } from "@lightstart/dev/hooks";
import { generateAdmin } from "../../node/app.ts";

const IGNORED = [".light/", ".deployed/", "content/", "icons/", "public/"];

export default async function (ctx: CommandContext, payload: ServeFileChangedPayload): Promise<void> {
  if (IGNORED.some((prefix) => payload.path.startsWith(prefix))) return;
  await generateAdmin(ctx.projectDir);
}
