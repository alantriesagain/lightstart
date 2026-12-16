// This start's session: the conversation with the agent in the start's folder, and the
// SessionController over it (the agents, the trust, the store, the project folder, the records), a new one
// each start. The app configures the real app's conversation from its flags and gives the journal's
// commit source. Disposing ends the agent's process.
import { Controller } from "@lightstart/light/controller/class.ts";
import { Command, Suggestion } from "@lightstart/kernel/commands.ts";
import { agentId } from "../conversation/agent-id.ts";
import { CommitSource, NoCommitSource } from "../conversation/commits.ts";
import { Conversation } from "../conversation/conversation.ts";
import { SessionController } from "../host/session.ts";
import { current } from "../current.ts";

export class SessionHolder extends Controller {
  /** This start's; set once the start made its conversation. */
  current!: SessionController;

  constructor() {
    super("session");
  }

  /** The real app's conversation flags: the CLI, arguments, model (none by default). */
  configureConversation(_conversation: Conversation): void {}

  /** The journal's commit source (none by default). */
  commitSource(): CommitSource {
    return new NoCommitSource();
  }

  override connected(): Promise<void> | null {
    const where = current.folder.workspace.folder;
    const conversation = new Conversation(where);
    if (current.run.real) this.configureConversation(conversation);
    this.current = new SessionController(conversation, where, current.run.recordsRoot);
    this.current.commits = this.commitSource();
    current.session = this.current;
    return null;
  }

  /** The /agent and /handoff commands, per start (the kernel is new each start); the plugins controller's /trust goes before them. Nothing without a store. */
  registerCommands(): void {
    const store = this.current.store;
    if (store === null) return;
    const session = this.current;
    const ids = (): string => session.agents.map((a) => a.id()).join(", ");
    const complete = (arg: string): Suggestion[] => {
      const typed = arg.trim();
      const out: Suggestion[] = [];
      for (const a of session.agents) if (a.id().startsWith(typed)) out.push(new Suggestion(a.id(), a.id(), a.name()));
      return out;
    };
    const agent = new Command("/agent", "<id>", "start a new session with an agent (claude, or one a plugin brings), kept in config.json; /handoff keeps this session", "plugins", (arg: string) => {
      const id = arg.trim();
      if (id.length === 0) {
        current.screen.tell("agent " + session.agentId.peek() + " (" + ids() + "); /agent <id> starts a new session, /handoff <id> keeps this one");
        return;
      }
      const want = id.length > 0 ? agentId(id) : "claude";
      if (!session.agents.some((a) => a.id() === want)) {
        current.screen.tell(session.useAgent(want));
        return;
      }
      session.conversation.reset();
      const error = session.useAgent(want);
      if (error.length > 0) {
        current.screen.tell(error);
        return;
      }
      const written = store.setConfigValue("agent", want);
      current.screen.tell(written.length > 0 ? written : "agent " + want + ", kept in config.json");
    });
    agent.onComplete = complete;
    current.kernel.commands.add(agent);
    const handoff = new Command("/handoff", "<id>", "continue this session with another agent, its history kept (claude, or one a plugin brings)", "plugins", (arg: string) => {
      const id = arg.trim();
      if (id.length === 0) {
        current.screen.tell("agent " + session.agentId.peek() + " (" + ids() + "); /handoff <id> continues this session with it");
        return;
      }
      const error = session.handoff(id);
      const want = id.length > 0 ? agentId(id) : "claude";
      current.screen.tell(error.length > 0 ? error : "this session continues with agent " + want);
    });
    handoff.onComplete = complete;
    current.kernel.commands.add(handoff);
  }

  override disconnected(): Promise<void> | null {
    this.current.conversation.kill();
    return null;
  }
}
