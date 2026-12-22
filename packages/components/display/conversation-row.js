import { html, nothing } from "@lightstart/light/html";
import T from "@lightstart/light/types";
import { defineComponent } from "@lightstart/light";
import { lcText } from "../utils/text.js";

export default defineComponent({
  tag: "lc-conversation-row",
  style: true,
  props: {
    name: "",
    src: "",
    seed: "",
    last: "",
    time: "",
    unread: 0,
    muted: false,
    pinned: false,
    active: false,
    typing: false,
  },
  events: {
    select: T.object({}),
  },
  _select() {
    this.$emit("select", {});
  },
  _ariaLabel() {
    const parts = [this.name];
    if (this.muted) parts.push(lcText("lc-conversation-row", "muted"));
    if (this.pinned) parts.push(lcText("lc-conversation-row", "pinned"));
    if (this.unread > 0) parts.push(lcText("lc-conversation-row", "unread", { count: this.unread > 99 ? "99+" : String(this.unread) }));
    parts.push(this.typing ? lcText("lc-conversation-row", "typing") : this.last, this.time);
    return parts.filter(Boolean).join(", ");
  },
  render() {
    const unreadText = this.unread > 99 ? "99+" : String(this.unread);
    return html`
      <button
        type="button"
        part="lc-conversation-row-button"
        aria-current=${this.active ? "true" : nothing}
        aria-label=${this._ariaLabel()}
        @click=${this._select}
      >
        <lc-avatar
          part="lc-conversation-row-avatar"
          src=${this.src || nothing}
          name=${this.name || nothing}
          seed=${this.seed || nothing}
        ></lc-avatar>
        <span part="lc-conversation-row-text">
          <span part="lc-conversation-row-top">
            <span part="lc-conversation-row-name">${this.name}</span>
            <slot name="mark"></slot>
          </span>
          <span part="lc-conversation-row-bottom">
            <slot name="status"></slot>
            <span part="lc-conversation-row-last">${this.typing ? lcText("lc-conversation-row", "typing") : this.last}</span>
          </span>
        </span>
        <span part="lc-conversation-row-trailing">
          ${this.time ? html`<span part="lc-conversation-row-time">${this.time}</span>` : nothing}
          <span part="lc-conversation-row-meta">
            ${this.pinned ? html`<lc-icon part="lc-conversation-row-pinned" name="pin" size="14" aria-hidden="true"></lc-icon>` : nothing}
            ${this.muted ? html`<lc-icon part="lc-conversation-row-muted" name="bell-off" size="14" aria-hidden="true"></lc-icon>` : nothing}
            ${this.unread > 0
              ? html`<lc-badge part="lc-conversation-row-unread" primary size="sm">${unreadText}</lc-badge>`
              : nothing}
          </span>
        </span>
      </button>
    `;
  },
});

/**
 * Conversation Row Component
 *
 * @component
 * @category display
 * @tag lc-conversation-row
 *
 * A row in the list of chats: `lc-avatar`, the name with an optional `mark`
 * slot beside it, a one-line `last` preview that `typing` replaces, the time,
 * and a count of unread messages (99+ above 99). `muted`, `pinned`, the
 * unread count, the last line and the time are its accessible name, and the row is a real button
 * at least 64px tall. `active` marks the open chat with `aria-current`.
 *
 * @slot mark - A provider's mark beside the name
 * @slot status - Something before the last line, such as a delivery tick
 *
 * @part button - The button wrapping the row
 * @part avatar - The avatar
 * @part text - The name and last-line column
 * @part top - The name line
 * @part name - The conversation name
 * @part bottom - The last-line row
 * @part last - The last message preview (or typing text)
 * @part trailing - The time and state column
 * @part time - The formatted time
 * @part meta - The pinned, muted and unread marks
 * @part pinned - The pin icon when `pinned`
 * @part muted - The muted icon when `muted`
 * @part unread - The unread count badge
 *
 * @example
 * ```html
 * <lc-conversation-row
 *   name="Ana Souza"
 *   seed="ana"
 *   last="See you at eight!"
 *   time="20:14"
 *   unread="2"
 *   pinned
 * ></lc-conversation-row>
 * ```
 */
