// The kit's parts load on their own, with nothing of an app: the old agent id reads as light agent's,
// a conversation's model starts empty, and the screen's tab columns are declared and dropped by owner.
import { agentId } from "../conversation/agent-id.ts";
import { ChatModel } from "../conversation/model.ts";
import { TabColumnDecl } from "../screen/contributions.ts";
import { done, eq, ok } from "@lightstart/test/assert.ts";

eq("the old id is light agent's", agentId("harness"), "light-agent");
eq("on a worker too", agentId("harness@mac"), "light-agent@mac");
eq("another id is as it was", agentId("claude"), "claude");

const model = new ChatModel();
ok("a model starts with no turn and no request", model.openRequests().length === 0);

const d = new TabColumnDecl("board", "Board", 1.5);
eq("a tab column's declaration", d.id + " " + d.title + " " + String(d.order) + " " + d.owner, "board Board 1.5 ");

done();
