// This start's keymaps (host/keymaps.ts: the user's keys.json, the keymap in use, the ones the
// plugins brought), a new one each start over the start's kernel.
import { Controller } from "@lightstart/light/controller/class.ts";
import { KeymapController } from "../host/keymaps.ts";
import { current } from "../current.ts";

export class KeymapHolder extends Controller {
  /** This start's. */
  current = new KeymapController(current.kernel);

  constructor() {
    super("keymap");
    current.keymap = this.current;
  }

  override connected(): Promise<void> | null {
    this.current = new KeymapController(current.kernel);
    current.keymap = this.current;
    return null;
  }
}
