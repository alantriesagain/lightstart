// The chat column's widget: the conversation with the agent and the composer under it
// (chat-pane.ts, with the completion strip and the walk through the folder's messages), and the
// agent's questions, plans and permissions with their answers (request-panel.ts). Once a plugin
// mounts it as a column it plays the host's chat role, takes the keys its own parts use (the open
// question or plan, the strip while it shows, the history) and follows the conversation; what a
// line from the composer does is the plugin's (`onLine`).
import { HostChat } from "../host/chat-host.ts";
import { HubClient } from "../hub/client.ts";
import { SessionViewer } from "./session-viewer.ts";
import { current } from "../current.ts";
import { Column } from "../screen/contributions.ts";
import { ChatTarget } from "../chat/roles.ts";
import { Binder } from "@lightstart/kernel/actions.ts";
import { type KeyEvent } from "@lightstart/light/native/tui";
import { ChatPane } from "../chat/chat-pane.ts";

export class ChatWidget extends ChatTarget {
  readonly pane: ChatPane;
  /** What a line from the composer does when no question or plan takes it (null: nothing). */
  onLine: ((text: string) => void) | null = null;
  /** The watched session shown instead of the orchestrator's conversation (null for the orchestrator's own). */
  private viewer: SessionViewer | null = null;
  /** The chat's own title, back once a watched session goes. */
  private baseTitle = "Chat";
  /** A subagent's call to open once the watched session's model has it. */
  private pendingCall = "";
  private readonly chatHost: HostChat;
  /** The composer's text when the panel opened: text from before that is a message, never an answer. */
  private panelOpenedWith = "";

  constructor() {
    super();
    this.chatHost = new HostChat(current.session, current.screen, current.kernel, current.host.roles, current.folder);
    this.pane = new ChatPane(this.chatHost);
  }

  /** Show it as plugin `owner`'s column named `title`, at `order`, `widthAt` cells wide, and play the chat role; what the owner added goes when it does. */
  mount(owner: string, title: string, order: number, widthAt: (cols: number) => number): void {
    const screen = current.screen;
    const host = current.host;
    const pane = this.pane;
    screen.addColumn(owner, new Column("chat", title, order, pane, widthAt, 2, 1, pane.input, pane.view));
    this.owner = owner;
    this.baseTitle = title;
    this.composer = pane.composer;
    host.roles.chat = this;
    host.hook("conversationChanged")?.on(() => this.refreshConversation(), owner);
    const bind = new Binder(current.kernel.actions, owner, "chat");
    // The agent's question or plan takes the keys it uses while it is open (first, so the strip's and the history's come before).
    const panel = (key: KeyEvent): boolean => pane.panel.active && pane.panel.key(key, pane.input.isEmpty());
    bind.add("chat.panel.up", ["up"], "", panel);
    bind.add("chat.panel.down", ["down"], "", panel);
    bind.add("chat.panel.escape", ["escape"], "", panel);
    bind.add("chat.panel.enter", ["enter"], "", panel);
    bind.add("chat.panel.previous", ["left"], "", panel);
    bind.add("chat.panel.next", ["right"], "", panel);
    bind.add("chat.panel.mark", ["char: "], "", panel);
    bind.add("chat.panel.choose", ["char:1", "char:2", "char:3", "char:4", "char:5", "char:6", "char:7", "char:8", "char:9"], "", panel);
    // ↑↓ on the composer's first and last lines walk the folder's messages; elsewhere they move between the lines. Added before the strip's, so the strip's ↑↓ come first while it shows.
    bind.add("chat.history.back", ["up"], "", (_key: KeyEvent) => pane.historyBack());
    bind.add("chat.history.forward", ["down"], "", (_key: KeyEvent) => pane.historyForward());
    // The completion strip, while it shows: Tab puts the highlighted one in; Enter on a command's name or value runs the command with it.
    bind.add("chat.strip.accept", ["tab"], "", (_key: KeyEvent) => pane.acceptSuggestion());
    bind.add("chat.strip.run", ["enter"], "", (_key: KeyEvent) => pane.runSuggestion());
    for (const spec of ["up", "down"]) bind.add("chat.strip." + spec, [spec], "", (_key: KeyEvent) => pane.moveSuggestion(spec === "up" ? -1 : 1));
    bind.add("chat.strip.hide", ["escape"], "", (_key: KeyEvent) => pane.hideSuggestions());
    // A watched session's chat: Esc with nothing typed (and no question or strip open) goes back to the orchestrator.
    bind.add("chat.viewer.back", ["escape"], "", (_key: KeyEvent) => {
      if (this.viewer === null || pane.panel.active || pane.strip.visible || !pane.input.isEmpty()) return false;
      this.unwatch();
      return true;
    });
    // The composer's editing, in the "input" scope (after every other).
    pane.composer.addActions(new HostChat(current.session, screen, current.kernel, host.roles, current.folder), owner);
  }

  override showChat(): void {
    this.pane.showChat();
  }

  /** Send a line as a message to the agent (a plugin's submit too): never an answer to the panel. */
  override submit(text: string): void {
    this.pane.strip.hide();
    const viewer = this.viewer;
    if (viewer !== null) {
      viewer.sendUser(text);
      return;
    }
    const fn = this.onLine;
    if (fn !== null) fn(text);
  }

  /**
   * Show session `key`'s conversation in the chat, read from the hub and drawn by the same views;
   * "orchestrator" (or no key) goes back to this lightcode's own conversation. Nothing of any
   * agent is started, reset or resumed: watching only opens the session's stream, and switching
   * closes it.
   */
  watch(key: string, callId: string, project: string, title: string, hubRoot: string): void {
    if (key.length === 0 || key === "orchestrator") {
      this.unwatch();
      return;
    }
    const shown = this.viewer;
    if (shown !== null && shown.target === key) {
      this.pendingCall = callId;
      this.revealCall();
      return;
    }
    this.closeViewer();
    if (hubRoot.length === 0) {
      this.unwatch();
      return;
    }
    const viewer = new SessionViewer(new HubClient(hubRoot), key, project, title);
    viewer.onUpdate = () => this.refreshViewer();
    viewer.onTell = (text: string) => current.screen.tell(text);
    this.viewer = viewer;
    this.pendingCall = callId;
    this.chatHost.viewerConversation = viewer;
    current.screen.retitle("chat", "Chat · " + (project.length > 0 ? project : key) + " / " + viewer.title);
    viewer.start();
    this.pane.showChat();
    this.pane.refresh();
    this.refreshViewer();
  }

  /** Go back to the orchestrator's own conversation exactly as it was; the watched stream is closed. */
  unwatch(): void {
    if (this.viewer === null) return;
    this.closeViewer();
    current.screen.retitle("chat", this.baseTitle);
    this.pane.showChat();
    this.pane.refresh();
  }

  private closeViewer(): void {
    const viewer = this.viewer;
    this.viewer = null;
    this.pendingCall = "";
    if (viewer === null) return;
    viewer.onUpdate = null;
    viewer.onTell = null;
    viewer.stop();
    if (this.chatHost.viewerConversation === viewer) this.chatHost.viewerConversation = null;
  }

  /** A watched session's model changed: draw it, its requests, and a subagent's call once it is there. */
  private refreshViewer(): void {
    const viewer = this.viewer;
    if (viewer === null) return;
    const pane = this.pane;
    pane.refresh();
    this.revealCall();
    const open = viewer.model.openRequests();
    const panel = pane.panel;
    const item = panel.item;
    if (item !== null && item.state !== "open") panel.close();
    if (open.length > 0 && panel.item === null) {
      this.panelOpenedWith = pane.input.value();
      panel.agentName = viewer.title;
      panel.open(open[0]);
      current.screen.focus("chat");
    } else if (panel.item !== null) {
      panel.$requestUpdate();
    }
  }

  private revealCall(): void {
    const viewer = this.viewer;
    if (viewer === null || this.pendingCall.length === 0) return;
    const item = viewer.model.tool(this.pendingCall);
    if (item === null) return;
    if (!item.expanded) viewer.toggle(item);
    this.pendingCall = "";
    this.pane.refresh();
  }

  /**
   * A line the user typed in the composer: kept for ↑, the walk ended, then the open question or
   * plan's answer, unless the composer already held it when the panel opened: that line is a
   * message to the agent, not an answer.
   */
  override typed(text: string): void {
    const pane = this.pane;
    const before = pane.panel.active && text === this.panelOpenedWith;
    if (!pane.panel.active || before) current.session.remember(text, current.folder.workspace.folder);
    pane.leaveHistory();
    if (pane.panel.active && !before) {
      pane.panel.submitText(text);
      return;
    }
    this.submit(text);
  }

  /** Show request `id` in the panel (a desktop notification's click): the chat column, its question open. */
  override showRequest(id: string): void {
    const conversation = current.session.conversation;
    const item = conversation.model.openRequests().find((r) => r.requestId === id) ?? null;
    if (item === null) return;
    const panel = this.pane.panel;
    this.panelOpenedWith = this.pane.input.value();
    panel.agentName = conversation.agent.name();
    panel.open(item);
    current.screen.focus("chat");
  }

  private refreshConversation(): void {
    // A watched session's chat is drawn from its own model; the orchestrator's changes wait until it is back.
    if (this.viewer !== null) return;
    const pane = this.pane;
    const conversation = current.session.conversation;
    pane.refresh();
    pane.takeWithdrawn();
    const open = conversation.model.openRequests();
    const panel = pane.panel;
    const shown = panel.item;
    if (shown !== null && shown.state !== "open") panel.close();
    if (open.length > 0 && panel.item === null) {
      this.panelOpenedWith = pane.input.value();
      panel.agentName = conversation.agent.name();
      panel.open(open[0]);
      current.screen.focus("chat");
    } else if (panel.item !== null) {
      // The shown request's title says how many others wait.
      panel.$requestUpdate();
    }
  }
}
