// A watched session's conversation in the orchestrator's chat: its own viewer ChatModel and
// StatusInfo, filled from the session's streamed event batches (the start of what it keeps, then
// live), or the orchestrator's own conversation. It is a Conversation only so the chat's views can
// draw it; nothing here starts, resets, resumes or interrupts an agent: the stream is read through
// the hub, the user's words and answers go back through it, and switching away closes the stream.
import { Conversation } from "../conversation/conversation.ts";
import { applyEvents } from "../conversation/events.ts";
import { ChatModel, Item, NOTICE, THINKING, TOOL } from "../conversation/model.ts";
import { Reply } from "../conversation/requests.ts";
import { StatusInfo } from "../conversation/status-info.ts";
import { EventsHandle, HubClient } from "../hub/client.ts";
import { EventBatch, RequestAnswer } from "../hub/protocol.ts";
import { parseJson } from "@lightstart/lib/json.ts";

export class SessionViewer extends Conversation {
  /** The session key this shows, and the project and title its chat names. */
  readonly target: string;
  readonly project: string;
  /** Called when a batch changed the model, so the chat draws again. */
  onUpdate: (() => void) | null = null;
  /** Called with a line for the user (a send or answer that did not go through). */
  onTell: ((text: string) => void) | null = null;
  private readonly hub: HubClient;
  private handle: EventsHandle | null = null;

  constructor(hub: HubClient, target: string, project: string, title: string) {
    super("");
    this.hub = hub;
    this.target = target;
    this.project = project;
    this.title = title.length > 0 ? title : target;
    this.model = new ChatModel();
    this.info = new StatusInfo();
  }

  /** Open the stream at the start of what the session keeps, then follow it live. */
  start(): void {
    this.stop();
    this.model = new ChatModel();
    this.info = new StatusInfo();
    this.handle = this.hub.events(this.target, 0, (batch: EventBatch) => this.applyBatch(batch), () => {
      this.handle = null;
    });
  }

  /** Close the stream; the viewer keeps what it drew (none of the session's agents is touched). */
  stop(): void {
    const handle = this.handle;
    this.handle = null;
    if (handle !== null) handle.close();
  }

  private applyBatch(batch: EventBatch): void {
    if (batch.reset) {
      this.model = new ChatModel();
      this.info = new StatusInfo();
    }
    applyEvents(this.model, this.info, parseJson(batch.events));
    const fn = this.onUpdate;
    if (fn !== null) fn();
  }

  /** Send the user's words to the watched session, as the user (never the assistant). */
  sendUser(text: string): void {
    void this.hub.user(this.target, text).then((answer) => {
      if (answer.delivered || answer.queued) return;
      const fn = this.onTell;
      if (fn !== null) fn(answer.why.length > 0 ? answer.why : "the message did not go through");
    });
  }

  /** Answer a request open in the watched session through the hub (the Inbox's path). */
  override respond(item: Item, reply: Reply): void {
    const answer = new RequestAnswer();
    answer.target = this.target;
    answer.id = item.requestId;
    if (item.category === "plan") {
      answer.choice = reply.state === "approved" ? "approve" : "reject";
      answer.message = reply.message;
    } else if (item.permission || item.category === "permission") {
      const first = reply.answers.length > 0 && reply.answers[0].labels.length > 0 ? reply.answers[0].labels[0] : "";
      if (first.length > 0) answer.choice = first;
      else answer.state = "cancelled";
    } else {
      const entries: unknown[] = [];
      for (const a of reply.answers) {
        const labels: unknown[] = [];
        for (const l of a.labels) labels.push(l);
        const v: unknown = { question: a.question, labels, text: a.text };
        entries.push(v);
      }
      answer.answers = JSON.stringify(entries);
      if (reply.state !== "answered") answer.state = "cancelled";
    }
    this.model.settle(item.requestId, reply.state);
    this.changed();
    void this.hub.answer(answer).then((r) => {
      if (r.ok) return;
      const fn = this.onTell;
      if (fn !== null) fn(r.why.length > 0 ? r.why : "the answer did not go through");
    });
  }

  override toggle(item: Item): string {
    if (item.kind !== TOOL && item.kind !== THINKING && item.kind !== NOTICE) return "";
    item.expanded = !item.expanded;
    this.model.touch(item);
    return "";
  }

  override loadEarlier(): boolean {
    return false;
  }

  override withdraw(): string {
    return "";
  }
}
