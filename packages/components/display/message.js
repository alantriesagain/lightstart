import { html, nothing } from "@lightstart/light/html";
import T from "@lightstart/light/types";
import { defineComponent } from "@lightstart/light";
import { lcText } from "../utils/text.js";

/** @type {Record<string, string>} */
const STATE_ICONS = {
  sending: "clock",
  sent: "check",
  delivered: "check-check",
  read: "check-check",
  failed: "circle-alert",
};

export default defineComponent({
  tag: "lc-message",
  style: true,
  icons: ["check", "check-check", "clock", "circle-alert"],
  props: {
    mine: false,
    text: "",
    time: "",
    state: T.string({
      defaultValue: "",
      enum: ["", "sending", "sent", "delivered", "read", "failed"],
    }),
    author: "",
    authorColor: "",
    position: T.string({
      defaultValue: "single",
      enum: ["single", "first", "middle", "last"],
    }),
  },
  events: {
    "message-retry": T.object({}),
  },
  _retry() {
    this.$emit("message-retry", {});
  },
  render() {
    const showAuthor = this.author && (this.position === "single" || this.position === "first");
    const showState = this.mine && Boolean(this.state);
    const stateIcon = STATE_ICONS[this.state];
    const stateLabel = this.state ? lcText("lc-message", this.state) : "";
    const showMeta = Boolean(this.time) || showState;
    return html`
      <div part="lc-message-bubble">
        ${showAuthor
          ? html`<span
              part="lc-message-author"
              style=${this.authorColor ? `--lc-message-author-color: ${this.authorColor}` : nothing}
            >${this.author}</span>`
          : nothing}
        <slot name="quote" part="lc-message-quote"></slot>
        <slot name="media" part="lc-message-media"></slot>
        ${this.text ? html`<span part="lc-message-text">${this.text}</span>` : nothing}
        <slot part="lc-message-content"></slot>
        <slot name="reactions" part="lc-message-reactions"></slot>
      </div>
      ${showMeta
        ? html`<div part="lc-message-meta">
            ${this.time ? html`<span part="lc-message-time">${this.time}</span>` : nothing}
            ${showState
              ? html`<span
                  part="lc-message-state"
                  data-state=${this.state}
                  role="img"
                  aria-label=${stateLabel}
                ><lc-icon name=${stateIcon} size="14"></lc-icon></span>`
              : nothing}
          </div>`
        : nothing}
      ${this.mine && this.state === "failed"
        ? html`<button type="button" part="lc-message-retry" @click=${this._retry}>
            ${lcText("lc-message", "retry")}
          </button>`
        : nothing}
    `;
  },
});

/**
 * Message Component
 *
 * @component
 * @category display
 * @tag lc-message
 *
 * One bubble in a conversation: its text is always drawn as text, never HTML,
 * with line breaks kept and long words wrapped. `mine` moves it to the end of
 * the row and gives it the accent surface; `state` draws a delivery mark beside
 * the time only on your own messages (sent: one check, delivered: two, read:
 * two in the accent colour), and a failed message offers a Retry button that
 * emits `message-retry`. `position` is the bubble's place in a run by one
 * speaker: first and single separations are wider and corners tighten on the
 * speaker's side through middle and last. `author` shows above the text on the
 * first message of a run (or a single one), tinted by `authorColor`.
 *
 * @slot quote - A quoted message above the text
 * @slot media - Images or video above the text
 * @slot - Rich content, under `text` when there is any
 * @slot reactions - Reaction chips under the text
 *
 * @part bubble - The message surface
 * @part author - The speaker's name above the first message of a run
 * @part text - The text
 * @part content - The default slot
 * @part quote - The quote slot
 * @part media - The media slot
 * @part reactions - The reactions slot
 * @part meta - The time and delivery state row
 * @part time - The formatted time
 * @part state - The delivery state mark
 * @part retry - The Retry button of a failed message
 *
 * @example
 * ```html
 * <lc-message position="first" author="Ana" text="Are we still on for tonight?"></lc-message>
 * <lc-message position="last" mine state="read" time="20:14" text="Yes! See you at 8."></lc-message>
 * ```
 */
