/**
 * @lightstart/stt/worker: the module worker a transcription runs in. It
 * serves one engine over `@lightstart/rpc`; the page talks to it through the
 * same frames every light worker uses.
 */

import { portOf, serve } from "@lightstart/rpc";
import { createTransformersEngine } from "./engines/transformers.ts";
import { createSttHandlers } from "./worker/handlers.ts";

serve(portOf(self), createSttHandlers(createTransformersEngine()));
