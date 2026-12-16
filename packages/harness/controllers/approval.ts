// This start's approval mode (host/approval.ts: what asks for permission), a new one each start
// over the start's kernel.
import { Controller } from "@lightstart/light/controller/class.ts";
import { ApprovalController } from "../host/approval.ts";
import { current } from "../current.ts";

export class ApprovalHolder extends Controller {
  /** This start's. */
  current = new ApprovalController(current.kernel);

  constructor() {
    super("approval");
    current.approval = this.current;
  }

  override connected(): Promise<void> | null {
    this.current = new ApprovalController(current.kernel);
    current.approval = this.current;
    return null;
  }
}
