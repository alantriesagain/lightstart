// This start's screen (the columns, the tabs, the band, the segments, the menus, the active column,
// the message, the focus), a new one each start over the start's kernel.
import { Controller } from "@lightstart/light/controller/class.ts";
import { ScreenController } from "../screen/screen.ts";
import { current } from "../current.ts";

export class ScreenHolder extends Controller {
  /** This start's. */
  current = new ScreenController(current.kernel, "chat");

  constructor() {
    super("screen");
    current.screen = this.current;
  }

  override connected(): Promise<void> | null {
    this.current = new ScreenController(current.kernel, "chat");
    current.screen = this.current;
    return null;
  }
}
