/**
 * @file `serve:before`: generate the admin app before `light serve` starts,
 * so `/admin` answers its page and `.light/admin/main.ts` exists.
 */

import type { CommandContext } from "@lightstart/cli";
import type { ServeBeforePayload } from "@lightstart/dev/hooks";
import { generateAdmin } from "../../node/app.ts";

export default async function (ctx: CommandContext, _payload: ServeBeforePayload): Promise<void> {
  await generateAdmin(ctx.projectDir);
}
