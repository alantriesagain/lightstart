import { windowTitle } from "./ansi.ts";
import { done, eq } from "../assert.ts";

{
  eq("a plain title is written as it is", windowTitle("lightcode · main"), "\x1b]0;lightcode · main\x07");
  eq("C0 controls, DEL and C1 controls become spaces, so the title cannot end the sequence or start another", windowTitle("a\x07b\x1b]52;c;x\x7fc\x9cd\x9be"), "\x1b]0;a b ]52;c;x c d e\x07");
}

done();
