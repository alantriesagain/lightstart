// The panel above the composer while the agent waits on the user: a request's questions, every
// one listed in a strip under the title and one shown at a time (↑↓ or a number choose, Space
// marks options of a multi-select, Enter answers, or the user's own words typed in the composer;
// ← and → move between the questions, an answered one showing its answer, which answering again
// replaces), or a plan (approve, or keep planning with the composer's text as feedback). The set
// is sent once every question has an answer; Esc declines it. The finished reply goes to
// the conversation, and the agent's adapter writes it as its agent expects (conversation/requests.ts).
// The question takes one line, clipped to the panel, so the options stay on screen however long it
// is; the transcript above shows it whole.
import { palette } from "@lightstart/tui/palette.ts";
import { clipText } from "@lightstart/tui/text.ts";
import { Item, PLAN } from "../conversation/model.ts";
import { ChatHost } from "./host.ts";
import { Answer, Question, Reply } from "../conversation/requests.ts";
import { OptionList, choiceItems, planItems, questionItems } from "./option-list.ts";
import { SelectItem } from "@lightstart/tui/select.ts";
import { type KeyEvent, type MouseEvent, TemplateResult, View, html } from "@lightstart/light/native/tui";

/** The question's cells before the panel has a width (its first frame): the chat column's usual width less the border. */
const QUESTION_CELLS = 50;

/** What the user has done on one question: the options marked (a multi-select) and the answer recorded, if any. */
export class Draft {
  marks = new Set<number>();
  answer: Answer | null = null;
}

export class RequestPanel extends View {
  readonly host: ChatHost;
  item: Item | null = null;
  questions: Question[] = [];
  /** The agent's name, as the panel says it ("Claude asks"). */
  agentName = "the agent";
  /** The question shown. */
  index = 0;
  /** The highlighted row. */
  cursor = 0;
  /** One per question, in the questions' order. */
  drafts: Draft[] = [];
  /** The option rows, drawn by a Select: the cursor, the marks and the chosen row of the question shown. */
  private list = new OptionList();

  constructor(host: ChatHost) {
    super();
    this.host = host;
    this.list.onChoose = (row: number) => this.picked(row);
  }

  get active(): boolean {
    return this.item !== null;
  }

  private isPlan(): boolean {
    const item = this.item;
    return item !== null && item.category === PLAN;
  }

  /** The request is a permission's: its options answer it, and the composer cannot. */
  private isPermission(): boolean {
    const item = this.item;
    return item !== null && (item.permission || item.category === "permission");
  }

  /** How many other open requests wait while this one is shown. */
  private waiting(): number {
    const shown = this.item;
    let open = 0;
    for (const item of this.host.current().model.openRequests()) if (item !== shown) open++;
    return open;
  }

  open(item: Item): void {
    this.item = item;
    this.questions = item.questions;
    this.index = 0;
    this.cursor = 0;
    this.drafts = [];
    for (let i = 0; i < item.questions.length; i++) this.drafts.push(new Draft());
    this.prepare();
    this.$requestUpdate();
  }

  /** The draft of the question shown. */
  private draft(): Draft {
    const d = this.drafts[this.index];
    return d === undefined ? new Draft() : d;
  }

  /** The marks of the question shown. */
  get chosen(): Set<number> {
    return this.draft().marks;
  }

  /** The answers recorded so far, in the questions' order. */
  get answers(): Answer[] {
    const out: Answer[] = [];
    for (const d of this.drafts) if (d.answer !== null) out.push(d.answer);
    return out;
  }

  /** Show question `index`, the cursor on its answer when it has one. */
  private show(index: number): void {
    const n = this.questions.length;
    if (n === 0) return;
    this.index = ((index % n) + n) % n;
    this.cursor = 0;
    const q = this.questions[this.index];
    const a = this.draft().answer;
    if (a !== null && a.text.length === 0 && a.labels.length > 0) {
      const at = q.options.findIndex((o) => o.label === a.labels[0]);
      if (at >= 0) this.cursor = at;
    } else if (a !== null && a.text.length > 0) this.cursor = q.options.length;
    this.prepare();
    this.$requestUpdate();
  }

  close(): void {
    this.item = null;
    this.$requestUpdate();
  }

  /** The rows of the current step: options plus "your own words", or the plan's two choices. */
  private rowCount(): number {
    if (this.isPlan()) return 2;
    const q = this.questions[this.index];
    return q === undefined ? 0 : q.options.length + (this.isPermission() ? 0 : 1);
  }

  /** Whether the question shown takes several marks. */
  private isMulti(): boolean {
    if (this.isPlan() || this.isPermission()) return false;
    const q = this.questions[this.index];
    return q !== undefined && q.multi;
  }

  /** The chosen option of a single-choice question, as the Select's value. */
  private singleValue(): string {
    const q = this.questions[this.index];
    if (q === undefined) return "";
    const a = this.draft().answer;
    if (a === null || a.text.length > 0 || a.labels.length === 0) return "";
    const at = q.options.findIndex((o) => o.label === a.labels[0]);
    return at >= 0 ? String(at) : "";
  }

  /** The rows the request offers, the "Something else" row last unless a permission has no free answer. */
  private optionItems(): SelectItem[] {
    if (this.isPlan()) return planItems();
    const q = this.questions[this.index];
    if (q === undefined) return [];
    const labels: string[] = [];
    const details: string[] = [];
    for (const o of q.options) {
      labels.push(o.label);
      details.push(o.description);
    }
    if (this.isPermission()) return choiceItems(labels);
    const a = this.draft().answer;
    const something = a !== null && a.text.length > 0 ? "answered: " + a.text : "type it below, Enter sends it";
    return questionItems(labels, details, something);
  }

  /** Write the panel's state into the Select before it draws or takes a key. */
  private prepare(): void {
    this.list.cursor = this.cursor;
    this.list.marks = this.chosen;
    this.list.value = this.singleValue();
    this.list.setItems(this.optionItems(), this.isMulti());
    this.list.sync();
  }

  /** A row chosen, a digit or a press, or one toggled in a multi-select. */
  private picked(row: number): void {
    this.cursor = row;
    if (this.list.multi) {
      this.$requestUpdate();
      return;
    }
    this.choose(row);
  }

  private finish(reply: Reply): void {
    const item = this.item;
    this.close();
    if (item === null) return;
    this.host.current().respond(item, reply);
    this.host.screen().tell(reply.state === "approved" ? "plan approved" : reply.state === "answered" ? "answer sent" : "declined");
  }

  /** A reply declining the request, saying why. */
  private declined(message: string): Reply {
    const r = new Reply("declined");
    r.message = message;
    return r;
  }

  private hint(text: string): void {
    this.host.screen().tell(text);
  }

  /** Record `answer` for the question shown and move to the next one without an answer, sending once every question has one. */
  private answer(answer: Answer): void {
    const item = this.item;
    if (item === null) return;
    this.draft().answer = answer;
    const n = this.questions.length;
    for (let step = 1; step <= n; step++) {
      const at = (this.index + step) % n;
      const d = this.drafts[at];
      if (d !== undefined && d.answer === null) {
        this.show(at);
        return;
      }
    }
    const r = new Reply("answered");
    r.answers = this.answers;
    this.finish(r);
  }

  /** Enter (or a press) on row `row`. */
  private choose(row: number): void {
    const item = this.item;
    if (item === null) return;
    if (this.isPlan()) {
      if (row === 0) this.finish(new Reply("approved"));
      else this.hint("Write what to change in the box below and press Enter.");
      return;
    }
    const q = this.questions[this.index];
    if (q === undefined) return;
    if (row >= q.options.length) {
      this.hint("Write your answer in the box below and press Enter.");
      return;
    }
    const a = new Answer(q.question, q.multi);
    if (q.multi) {
      const marks = this.chosen;
      if (marks.size === 0) marks.add(row);
      for (let i = 0; i < q.options.length; i++) if (marks.has(i)) a.labels.push(q.options[i].label);
    } else a.labels.push(q.options[row].label);
    this.answer(a);
  }

  /** The composer's text while the panel is open: a free answer, or feedback on the plan; a permission takes only its options. */
  submitText(text: string): void {
    if (this.isPlan()) {
      this.finish(this.declined(text));
      return;
    }
    if (this.isPermission()) {
      this.hint("Choose one of the options: a permission has no answer in your own words.");
      return;
    }
    const q = this.questions[this.index];
    if (q === undefined) return;
    const a = new Answer(q.question, q.multi);
    a.text = text;
    this.answer(a);
  }

  /** Keys while the panel is open; answers whether it took the key. */
  key(e: KeyEvent, composerEmpty: boolean): boolean {
    const name = e.key;
    this.prepare();
    const rows = this.rowCount();
    if (name === "up" || name === "down") {
      this.list.key(e);
      this.cursor = this.list.cursor;
      this.$requestUpdate();
      return true;
    }
    if (name === "escape") {
      this.finish(this.declined(this.isPlan() ? "The user stopped here; wait for their next message." : "The user dismissed the question."));
      return true;
    }
    if (!composerEmpty) return false;
    if ((name === "left" || name === "right") && !this.isPlan() && this.questions.length > 1) {
      this.show(this.index + (name === "left" ? -1 : 1));
      return true;
    }
    if (name === "enter") {
      this.choose(this.cursor);
      return true;
    }
    if (e.typed(" ") && !this.isPlan()) {
      const q = this.questions[this.index];
      if (q !== undefined && q.multi && this.cursor < q.options.length) {
        this.list.key(e);
        this.cursor = this.list.cursor;
        this.$requestUpdate();
        return true;
      }
    }
    const digit = e.typedText();
    if (digit.length === 1 && digit >= "1" && digit <= "9") {
      const row = digit.charCodeAt(0) - 49;
      if (row < rows) {
        this.cursor = row;
        if (this.list.multi) this.choose(row);
        else this.list.key(e);
        return true;
      }
    }
    return false;
  }

  /** The strip naming every question of the set: the one shown highlighted, an answered one ticked. */
  private strip(): TemplateResult {
    const parts: TemplateResult[] = [];
    for (let i = 0; i < this.questions.length; i++) {
      const q = this.questions[i];
      const d = this.drafts[i];
      const on = i === this.index;
      const name = (d !== undefined && d.answer !== null ? "✓ " : "") + (q.header.length > 0 ? q.header : "Question " + String(i + 1));
      parts.push(html`<span fg=${on ? palette.warn : palette.dim} bold=${on} @mousedown=${(e: MouseEvent) => { if (e.button === 0) this.show(i); }}>${(i > 0 ? "  " : "") + name}</span>`);
    }
    return html`<p wrap="none">${parts}</p>`;
  }

  override render(): unknown {
    const item = this.item;
    if (item === null) return html``;
    const more = this.waiting();
    if (this.isPlan())
      return html`<div border title=${"Plan ready" + (more > 0 ? " · " + String(more) + " more waiting" : "")} fg=${palette.warn}><div fg=${palette.paneText}>
        <p>${item.text.length > 0 ? "The plan is above. Start working on it?" : this.agentName + " finished planning. Start working on it?"}</p>
        ${this.list.select}
        <p fg=${palette.dim}>↑↓ or 1–2 choose · Enter · Esc stops here</p>
      </div></div>`;
    const q = this.questions[this.index];
    if (q === undefined) return html``;
    const several = this.questions.length > 1;
    const title = this.agentName + " asks" + (several ? " (" + String(this.index + 1) + "/" + String(this.questions.length) + ")" : "") + (q.header.length > 0 ? " · " + q.header : "") + (more > 0 ? " · " + String(more) + " more waiting" : "");
    const keys = (q.multi ? "↑↓ move · Space marks · Enter answers" : "↑↓ or a number chooses · Enter answers") + (several ? " · ←→ other questions" : "") + " · Esc declines";
    return html`<div border title=${title} fg=${palette.warn}><div fg=${palette.paneText}>
      ${several ? this.strip() : html``}
      <p wrap="none" bold>${clipText(q.question, this.box.w > 2 ? this.box.w - 2 : QUESTION_CELLS)}</p>
      ${this.list.select}
      <p fg=${palette.dim}>${keys}</p>
    </div></div>`;
  }
}
