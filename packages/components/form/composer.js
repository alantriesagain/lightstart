import { html, nothing } from "@lightstart/light/html";
import T from "@lightstart/light/types";
import { defineComponent } from "@lightstart/light";
import { lcText } from "../utils/text.js";

export default defineComponent({
  tag: "lc-composer",
  style: true,
  props: {
    value: "",
    placeholder: "",
    label: "",
    disabled: false,
    busy: false,
    maxRows: 6,
    enter: T.string({
      defaultValue: "auto",
      enum: ["auto", "send", "newline"],
    }),
    _composing: T.boolean({ reactive: false, attribute: false, defaultValue: false }),
  },
  events: {
    "composer-input": T.object({ value: T.string() }),
    "composer-send": T.object({ value: T.string() }),
  },

  connected() {
    this._resize();
  },

  firstUpdated() {
    this._resize();
  },

  updated() {
    this._resize();
  },

  /** @returns {HTMLTextAreaElement | null} */
  _field() {
    return /** @type {HTMLTextAreaElement | null} */ (this.querySelector(":scope > [part~=lc-composer-shell] [part~=lc-composer-input]"));
  },

  _resize() {
    const field = this._field();
    if (!field || typeof getComputedStyle !== "function") return;
    const box = getComputedStyle(field);
    const lineHeight = Number.parseFloat(box.lineHeight) || Number.parseFloat(box.fontSize) * 1.5 || 24;
    const padding = (Number.parseFloat(box.paddingTop) || 0) + (Number.parseFloat(box.paddingBottom) || 0);
    const border = (Number.parseFloat(box.borderTopWidth) || 0) + (Number.parseFloat(box.borderBottomWidth) || 0);
    const rows = Math.max(1, Number(this.maxRows) || 6);
    const maxHeight = lineHeight * rows + padding + border;
    field.style.height = "auto";
    const needed = field.scrollHeight + border;
    const next = Math.min(Math.max(needed, lineHeight + padding + border), maxHeight);
    field.style.height = `${next}px`;
    field.style.overflowY = needed > maxHeight + 0.5 ? "auto" : "hidden";
  },

  /** @param {Event} e */
  _onInput(e) {
    e.stopPropagation();
    const field = /** @type {HTMLTextAreaElement} */ (e.target);
    this.value = field.value;
    this._resize();
    this.$emit("composer-input", { value: this.value });
  },

  _sendsOnEnter() {
    if (this.enter === "send") return true;
    if (this.enter === "newline") return false;
    return globalThis.matchMedia?.("(pointer: fine)")?.matches ?? true;
  },

  /** @param {KeyboardEvent} e */
  _onKeydown(e) {
    if (e.key !== "Enter") return;
    if (this._composing || e.isComposing || e.keyCode === 229) return;
    if (e.shiftKey) return;
    if (!this._sendsOnEnter()) return;
    e.preventDefault();
    if (this.disabled || this.busy) return;
    this._send();
  },

  _send() {
    const text = this.value.trim();
    if (!text || this.disabled || this.busy) return;
    this.$emit("composer-send", { value: text });
  },

  render() {
    const hasText = this.value.trim().length > 0;
    return html`
      <div part="lc-composer-shell" aria-busy=${this.busy ? "true" : nothing}>
        <div part="lc-composer-above"><slot name="above"></slot></div>
        <div part="lc-composer-row">
          <div part="lc-composer-start"><slot name="start"></slot></div>
          <textarea
            part="lc-composer-input"
            rows="1"
            .value=${this.value}
            placeholder=${this.placeholder || lcText("lc-composer", "placeholder")}
            aria-label=${this.label || lcText("lc-composer", "label")}
            ?disabled=${this.disabled}
            @input=${this._onInput}
            @keydown=${this._onKeydown}
            @compositionstart=${() => { this._composing = true; }}
            @compositionend=${() => { this._composing = false; }}
          ></textarea>
          <button
            type="button"
            part="lc-composer-send"
            ?hidden=${!hasText}
            ?disabled=${this.disabled || this.busy}
            aria-label=${lcText("lc-composer", "send")}
            @mousedown=${(/** @type {MouseEvent} */ e) => e.preventDefault()}
            @click=${this._send}
          ><lc-icon name="send" size="18"></lc-icon></button>
          <div part="lc-composer-end" ?hidden=${hasText}><slot name="end"></slot></div>
        </div>
      </div>
    `;
  },
});

/**
 * Composer Component
 *
 * @component
 * @category form
 * @tag lc-composer
 *
 * Where a message is written: a textarea that grows with the text up to
 * `maxRows` and then scrolls, beside a Send button that gives way to the `end`
 * slot (a microphone) while there is no text. Enter sends when `enter` is
 * `"send"`, makes a new line when `"newline"`, and in `"auto"` sends with a
 * fine pointer while making a new line on a touch screen; Shift+Enter always
 * makes a new line and an IME composition never sends. It emits
 * `composer-input` with the raw `{ value }` and `composer-send` with the
 * trimmed `{ value }`, keeps the focus in the text when Send is pressed so a
 * phone's keyboard stays open, never sends empty text, and never clears itself: the
 * app sets `value` after sending. `start` holds an attach button, `end` a
 * microphone while empty, and `above` a quoted reply.
 *
 * @slot start - A control before the textarea, such as an attach button
 * @slot end - Shown in place of Send while the text is empty
 * @slot above - Content above the row, such as a reply being quoted
 *
 * @part shell - The composer surface
 * @part above - The slot wrapper above the row
 * @part row - The row holding start, textarea, send and end
 * @part start - The start slot wrapper
 * @part input - The textarea
 * @part send - The Send button
 * @part end - The end slot wrapper
 *
 * @example
 * ```html
 * <lc-composer
 *   label="Message Ana"
 *   placeholder="Type a message"
 *   @composer-input=${(e) => draft = e.detail.value}
 *   @composer-send=${(e) => send(e.detail.value)}
 * ></lc-composer>
 * ```
 */
