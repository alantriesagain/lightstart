import { html, nothing } from "@lightstart/light/html";
import T from "@lightstart/light/types";
import { defineComponent } from "@lightstart/light";
import { lcText } from "../utils/text.js";
import { endTop, isAtEnd, nearTop, scrollTopForAnchor } from "../utils/message-scroll.js";

/** @import { Prop } from "../types.ts" */

export default defineComponent({
  tag: "lc-message-list",
  style: true,
  props: {
    loading: false,
    unread: 0,
    threshold: 48,
    ariaLabel: "",
    _atEnd: T.boolean({ attribute: false, defaultValue: true }),
    _olderLocked: T.boolean({ reactive: false, attribute: false, defaultValue: false }),
    _wired: T.boolean({ reactive: false, attribute: false, defaultValue: false }),
    _anchor: /** @type {Prop<Element | null>} */ (T.object({ reactive: false, attribute: false, defaultValue: null })),
    _anchorOffset: T.number({ reactive: false, attribute: false, defaultValue: 0 }),
    _resizeObserver: /** @type {Prop<ResizeObserver | null>} */ (T.object({ reactive: false, attribute: false, defaultValue: null })),
    _contentObserver: /** @type {Prop<ResizeObserver | null>} */ (T.object({ reactive: false, attribute: false, defaultValue: null })),
    _mutationObserver: /** @type {Prop<MutationObserver | null>} */ (T.object({ reactive: false, attribute: false, defaultValue: null })),
  },
  events: {
    "load-older": T.object({}),
    "end-change": T.object({ atEnd: T.boolean() }),
  },

  connected() {
    this._wire();
  },

  firstUpdated() {
    this._wire();
  },

  /** @param {{ changedProps: Map<string, unknown> }} arg */
  updated({ changedProps }) {
    if (!changedProps.has("threshold")) return;
    const viewport = this._viewport();
    if (!viewport) return;
    const atEnd = isAtEnd(viewport.scrollTop, viewport.clientHeight, viewport.scrollHeight, this.threshold);
    if (atEnd === this._atEnd) return;
    this._atEnd = atEnd;
    this.$emit("end-change", { atEnd });
  },

  /** @returns {HTMLElement | null} */
  _viewport() {
    return /** @type {HTMLElement | null} */ (this.querySelector(":scope > [part~=lc-message-list-viewport]"));
  },

  /** @returns {HTMLSlotElement | null} */
  _slot() {
    return /** @type {HTMLSlotElement | null} */ (this.querySelector(":scope > [part~=lc-message-list-viewport] [part~=lc-message-list-content] > slot"));
  },

  _wire() {
    if (this._wired) return;
    const viewport = this._viewport();
    if (!viewport) return;
    const slot = this._slot();
    const content = /** @type {HTMLElement | null} */ (this.querySelector(":scope > [part~=lc-message-list-viewport] [part~=lc-message-list-content]"));
    this._wired = true;

    const onScroll = () => this._onScroll();
    const onSlotChange = () => this._onContentChanged();
    viewport.addEventListener("scroll", onScroll, { passive: true });
    slot?.addEventListener("slotchange", onSlotChange);

    const resizeObserver = typeof ResizeObserver === "undefined"
      ? null
      : new ResizeObserver(() => {
          if (this._atEnd) viewport.scrollTop = endTop(viewport.clientHeight, viewport.scrollHeight);
          else this._captureAnchor(viewport);
        });
    resizeObserver?.observe(viewport);
    const contentObserver = typeof ResizeObserver === "undefined" || !content
      ? null
      : new ResizeObserver(() => this._onContentChanged());
    contentObserver?.observe(content ?? viewport);
    const mutationObserver = typeof MutationObserver === "undefined" || !slot
      ? null
      : new MutationObserver(() => this._onContentChanged());
    mutationObserver?.observe(slot ?? viewport, { childList: true });

    this._resizeObserver = resizeObserver;
    this._contentObserver = contentObserver;
    this._mutationObserver = mutationObserver;
    this.$own(() => {
      viewport.removeEventListener("scroll", onScroll);
      slot?.removeEventListener("slotchange", onSlotChange);
      resizeObserver?.disconnect();
      contentObserver?.disconnect();
      mutationObserver?.disconnect();
      this._resizeObserver = null;
      this._contentObserver = null;
      this._mutationObserver = null;
      this._wired = false;
    });

    if (this._atEnd) this._scrollToEndNow(viewport);
    else this._captureAnchor(viewport);
  },

  /** @param {HTMLElement} viewport */
  _scrollToEndNow(viewport) {
    viewport.scrollTop = endTop(viewport.clientHeight, viewport.scrollHeight);
  },

  /** @param {HTMLElement} viewport */
  _captureAnchor(viewport) {
    const slot = this._slot();
    const all = slot ? [...slot.children] : [];
    const messages = all.filter((child) => child.localName === "lc-message");
    const children = messages.length > 0 ? messages : all;
    const top = viewport.getBoundingClientRect().top;
    for (const child of children) {
      const rect = child.getBoundingClientRect();
      if (rect.bottom > top + 0.5) {
        this._anchor = child;
        this._anchorOffset = rect.top - top;
        return;
      }
    }
    this._anchor = null;
    this._anchorOffset = 0;
  },

  _onScroll() {
    const viewport = this._viewport();
    if (!viewport) return;
    const atEnd = isAtEnd(viewport.scrollTop, viewport.clientHeight, viewport.scrollHeight, this.threshold);
    if (atEnd !== this._atEnd) {
      this._atEnd = atEnd;
      this.$emit("end-change", { atEnd });
    }
    if (atEnd) {
      this._anchor = null;
      this._anchorOffset = 0;
    } else this._captureAnchor(viewport);
    if (!this._olderLocked && nearTop(viewport.scrollTop, this.threshold)) {
      this._olderLocked = true;
      this.$emit("load-older", {});
    }
  },

  _onContentChanged() {
    const viewport = this._viewport();
    if (!viewport) return;
    this._olderLocked = false;
    if (this._atEnd) {
      this._scrollToEndNow(viewport);
      return;
    }
    const anchor = this._anchor;
    if (!(anchor instanceof Element) || !anchor.isConnected || !viewport.contains(anchor)) return;
    const top = viewport.getBoundingClientRect().top;
    const after = anchor.getBoundingClientRect().top - top;
    const next = scrollTopForAnchor(viewport.scrollTop, this._anchorOffset, after, viewport.clientHeight, viewport.scrollHeight);
    if (Math.abs(next - viewport.scrollTop) >= 0.5) viewport.scrollTop = next;
    this._anchorOffset = anchor.getBoundingClientRect().top - viewport.getBoundingClientRect().top;
  },

  /** @param {{ smooth?: boolean }} [options] */
  scrollToEnd({ smooth = false } = {}) {
    const viewport = this._viewport();
    if (!viewport) return;
    const reduce = Boolean(globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches);
    const top = endTop(viewport.clientHeight, viewport.scrollHeight);
    if (smooth && !reduce) viewport.scrollTo({ top, behavior: "smooth" });
    else viewport.scrollTop = top;
  },

  render() {
    return html`
      <div
        part="lc-message-list-viewport"
        class="viewport"
        role="log"
        aria-label=${this.ariaLabel || lcText("lc-message-list", "label")}
      >
        <div part="lc-message-list-content" class="content">
          <slot @slotchange=${() => this._onContentChanged()}></slot>
        </div>
      </div>
      ${this.loading
        ? html`<div part="lc-message-list-loading" class="loading" aria-hidden="true"><lc-spinner size="xs"></lc-spinner></div>`
        : nothing}
      ${!this._atEnd
        ? html`<button
            type="button"
            part="lc-message-list-jump"
            class="jump"
            aria-label=${lcText("lc-message-list", "jump")}
            @click=${() => this.scrollToEnd({ smooth: true })}
          >
            <lc-icon name="arrow-down" size="18"></lc-icon>
            ${this.unread > 0
              ? html`<lc-badge part="lc-message-list-unread" class="unread" primary size="sm">${this.unread}</lc-badge>`
              : nothing}
          </button>`
        : nothing}
    `;
  },
});

/**
 * Message List Component
 *
 * @component
 * @category display
 * @tag lc-message-list
 *
 * The scrolling column that holds slotted `lc-message` children. It starts at
 * the end and sticks there when a message arrives, when media loads late, or
 * when its own height shrinks (a phone's keyboard opening), while leaving a
 * reader who has scrolled up exactly where they were. When older messages are
 * prepended, the first visible message stays in place; it is an `lc-message`
 * that holds the place, so a day's label between them may move to a new top. `threshold` is how many
 * pixels from an edge count as at the end (or near the top), default 48.
 * `load-older` fires once when the reader nears the top and not again until
 * the content changes; `end-change` carries `{ atEnd }`. `loading` draws a
 * small busy mark at the top, `unread` sits on the round jump-to-latest button
 * that appears while not at the end, and `ariaLabel` names the log.
 *
 * @slot - The messages
 *
 * @part viewport - The scrolling box, role="log"
 * @part content - The column inside it
 * @part loading - The small busy mark at the top
 * @part jump - The round jump-to-latest button
 * @part unread - The badge with the unread count on that button
 *
 * @example
 * ```html
 * <lc-message-list aria-label="Chat with Ana" @load-older=${loadOlder}>
 *   <lc-message text="Hi" position="single"></lc-message>
 *   <lc-message mine state="read" time="20:14" text="Hey!" position="single"></lc-message>
 * </lc-message-list>
 * ```
 */
