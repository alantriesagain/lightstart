import T from "@lightstart/light/types";
import { defineMixin } from "@lightstart/light";
import { withPointerDrag } from "./pointer-drag.js";

/** @import { PullToRefreshHost, Prop } from "../types.ts" */

const REFRESH_OFFSET = 48;

/**
 * @lightstart/components/mixins/pull-to-refresh
 *
 * The gesture a list of what-is-happening-now is expected to answer: drag down
 * from the top and it reloads. Built on `withPointerDrag`, so the pointer
 * bookkeeping, the frame coalescing and the teardown are not repeated here.
 *
 * It arms only when the scroller under the touch is already at its top, which
 * is what keeps it from fighting the scroller: a pull that starts mid-list is a
 * scroll and this never sees it. The scroller is the nearest scrollable
 * ancestor of the touch target (or the one the `scroller` selector names), so
 * a nested list picks its own. Anything that is not a pull down from the top
 * (a finger going up, a sideways swipe on a row, any move while unarmed) is
 * handed back to the page through `dragYields`, so the list keeps its native
 * scroll and its rows their own swipes.
 *
 * The pull moves the host with a `transform` and a rubber band that grows
 * stiffer the further it goes, up to `max`. Past `threshold` it is ready; the
 * host emits `ready`. Releasing ready springs the host to a small
 * `refreshing` offset until the promise settles, then springs back. Nothing
 * lays out per frame, and `prefers-reduced-motion` swaps the rubber band and
 * the spring for a linear pull and a short ease.
 *
 * While armed the scroller is given `overscroll-behavior-y: contain` (and its
 * previous value restored on release), so the browser's own overscroll and
 * pull never fire beside this one.
 *
 * `refresh()` runs the same `onRefresh()` and shows the same indicator, for a
 * Refresh button or F5; it is ignored while a refresh is already running.
 *
 * The host implements `onRefresh()` and renders the indicator off `pullY` (how
 * far, in px) and `refreshing` (whether the host's promise is still running).
 * A host that needs its own drag hooks should not use this: there is one
 * `onDragMove` to go round.
 *
 *   export default defineComponent({
 *     mixins: [withPullToRefresh()],
 *     tag: "my-list",
 *     async onRefresh() { await this.reload(); },
 *     render() { return html`<lc-pull-indicator .pull=${this.pullY} ?refreshing=${this.refreshing}></lc-pull-indicator>...`; },
 *   });
 *
 * Options: `threshold` (px past which a release refreshes, default 64),
 * `resistance` (how much of the drag the content follows, default 1),
 * `max` (px the pull stops at, default 96), `enabled` (a property name read at
 * `pointerdown`, so a view can disarm it while signed out), `mouse` (default
 * false: a pull is a touch gesture, and a mouse drag stays a text selection),
 * and `scroller` (the selector of the element whose scroll decides the top,
 * default `[data-scroller], [data-scroll-root]`, before the nearest scrollable
 * ancestor of the touch target).
 *
 * Events: `ready` when the threshold is crossed, `refreshing` when the refresh
 * starts, and `refreshed` once its promise settles.
 *
 * @param {{ threshold?: number, resistance?: number, max?: number, enabled?: string, mouse?: boolean, scroller?: string }} [options]
 */
export const withPullToRefresh = ({ threshold = 64, resistance = 1, max = 96, enabled, mouse = false, scroller = "[data-scroller], [data-scroll-root]" } = {}) =>
  defineMixin({
    mixins: [withPointerDrag({ capture: false, touchFallback: true, enabled, mouse })],

    props: {
      pullY: T.number({ defaultValue: 0, attribute: false }),
      refreshing: T.boolean({ defaultValue: false, attribute: false }),
      _armed: T.boolean({ reactive: false, defaultValue: false }),
      _wasReady: T.boolean({ reactive: false, defaultValue: false }),
      _scroller: /** @type {Prop<HTMLElement | null>} */ (T.object({ reactive: false, defaultValue: null })),
      _prevOverscroll: /** @type {Prop<string | null>} */ (T.object({ reactive: false, defaultValue: null })),
      _baseTransform: T.string({ reactive: false, defaultValue: "" }),
      _settleTimer: /** @type {Prop<ReturnType<typeof setTimeout> | null>} */ (T.object({ reactive: false, defaultValue: null })),
      _lastDy: T.number({ reactive: false, defaultValue: 0 }),
      _lastTime: T.number({ reactive: false, defaultValue: 0 }),
      _velocity: T.number({ reactive: false, defaultValue: 0 }),
    },

    connected() {
      this.$own(() => {
        if (this._settleTimer) clearTimeout(this._settleTimer);
        this._settleTimer = null;
        this._restoreOverscroll();
        this.style.transition = "";
      });
    },

    _reduced() {
      return Boolean(globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches);
    },

    /** @param {HTMLElement} el */
    _isScrollable(el) {
      const style = getComputedStyle(el);
      return (style.overflowY === "auto" || style.overflowY === "scroll") && el.scrollHeight > el.clientHeight;
    },

    /** @param {Event} event */
    _findScroller(event) {
      if (scroller) {
        const explicit = this.closest(scroller);
        if (explicit instanceof HTMLElement) return explicit;
      }
      let node = event.target instanceof Element ? event.target : null;
      while (node && node !== this) {
        if (node instanceof HTMLElement && this._isScrollable(node)) return node;
        node = node.parentElement;
      }
      if (this instanceof HTMLElement && this._isScrollable(this)) return this;
      return this.offsetParent instanceof HTMLElement ? this.offsetParent : null;
    },

    /** @param {HTMLElement | null} el */
    _scrollTopOf(el) {
      return Number(el?.scrollTop ?? globalThis.scrollY ?? 0);
    },

    /** @param {HTMLElement | null} el */
    _holdOverscroll(el) {
      if (!el) return;
      this._scroller = el;
      this._prevOverscroll = el.style.overscrollBehaviorY;
      el.style.overscrollBehaviorY = "contain";
    },

    _restoreOverscroll() {
      const el = this._scroller;
      if (el) el.style.overscrollBehaviorY = this._prevOverscroll ?? "";
      this._scroller = null;
      this._prevOverscroll = null;
    },

    /** @param {number} dy */
    _band(dy) {
      const distance = Math.max(0, dy) * resistance;
      if (this._reduced()) return Math.min(distance, max);
      if (distance <= threshold) return Math.min(distance, max);
      const room = Math.max(1, max - threshold);
      const over = distance - threshold;
      return Math.min(max, threshold + room * (1 - Math.exp(-over / (room * 0.55))));
    },

    /** @param {number} offset */
    _applyOffset(offset) {
      const base = this._baseTransform;
      this.style.transform = offset === 0 && !base ? "" : `${base} translate3d(0, ${offset}px, 0)`.trim();
    },

    /**
     * @param {number} to
     * @param {{ velocity?: number }} [options]
     */
    _settleTo(to, { velocity = 0 } = {}) {
      if (this._settleTimer) clearTimeout(this._settleTimer);
      this._settleTimer = null;
      const distance = Math.abs(to - this.pullY);
      const reduced = this._reduced();
      let duration = 0;
      if (distance > 0.5) {
        duration = reduced
          ? 150
          : Math.max(140, Math.min(520, 260 + distance * 1.2 - Math.min(120, Math.abs(velocity) * 60)));
        this.style.transition = reduced
          ? "transform 150ms ease"
          : `transform ${Math.round(duration)}ms cubic-bezier(0.22, 1.2, 0.36, 1)`;
        void this.offsetHeight;
      } else this.style.transition = "none";

      this.pullY = to;
      this._applyOffset(to);
      if (duration > 0) this._settleTimer = setTimeout(() => {
        this._settleTimer = null;
        this.style.transition = "";
        if (to === 0) this._applyOffset(0);
      }, duration + 60);
      else if (to === 0) this.style.transition = "";
    },

    /** @param {{ velocity?: number }} [options] */
    async _runRefresh({ velocity = 0 } = {}) {
      if (this.refreshing) return;
      this.refreshing = true;
      this._settleTo(Math.min(REFRESH_OFFSET, max), { velocity });
      this.$emit("refreshing", {});
      try {
        await /** @type {PullToRefreshHost} */ (this).onRefresh?.();
      } finally {
        this.refreshing = false;
        this._settleTo(0, {});
        this.$emit("refreshed", {});
      }
    },

    refresh() {
      return this._runRefresh();
    },

    /** @param {{ dx: number, dy: number }} move */
    dragYields({ dx, dy }) {
      return !this._armed || dy < 0 || Math.abs(dx) > Math.abs(dy);
    },

    /** @param {{ event: Event }} start */
    onDragStart({ event }) {
      this._wasReady = false;
      this._velocity = 0;
      this._lastDy = 0;
      this._lastTime = 0;
      this._baseTransform = this.style.transform ?? "";
      this.style.transition = "none";
      const el = this._findScroller(event);
      this._armed = !this.refreshing && this._scrollTopOf(el) <= 0;
      if (this._armed) this._holdOverscroll(el);
    },

    /** @param {{ dy: number, time: number }} move */
    onDragMove({ dy, time }) {
      if (!this._armed) return;
      if (this._lastTime && time > this._lastTime && dy !== this._lastDy)
        this._velocity = (dy - this._lastDy) / (time - this._lastTime);
      this._lastDy = dy;
      this._lastTime = time;
      const offset = this._band(dy);
      this.pullY = offset;
      this._applyOffset(offset);
      const ready = offset >= threshold;
      if (ready && !this._wasReady) {
        this._wasReady = true;
        this.$emit("ready", {});
      } else if (!ready) this._wasReady = false;
    },

    /** @param {{ cancelled?: boolean }} end */
    onDragEnd({ cancelled }) {
      const far = this._armed && !cancelled && this.pullY >= threshold;
      const velocity = this._velocity;
      this._armed = false;
      this._wasReady = false;
      this._restoreOverscroll();
      if (!far || this.refreshing) {
        this._settleTo(0, { velocity });
        return;
      }
      this._runRefresh({ velocity });
    },
  });

export default withPullToRefresh;
