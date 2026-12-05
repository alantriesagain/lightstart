import T from "@lightstart/light/types";
import { defineMixin } from "@lightstart/light";

/** @import { Prop, DragState, PointerDragHost } from "../types.ts" */

/**
 * @lightstart/components/mixins/pointer-drag
 *
 * A drag the host follows 1:1. The mixin owns the bookkeeping every drag needs
 * and no geometry: it gates the gesture, tracks one pointer, coalesces moves
 * into one animation frame, and releases everything on teardown. The host
 * declares what the deltas mean.
 *
 * Three hooks, all optional: `onDragStart({ x, y, event, pointerId, time })`
 * to snapshot whatever the move needs, `onDragMove({ dx, dy, x, y, pointerId,
 * time })` once per frame, and `onDragEnd({ dx, dy, x, y, cancelled,
 * pointerId, time })`. `time` is the event's `timeStamp` (for `onDragMove`,
 * the latest coalesced move's), so a host can measure a fling from the events.
 * `onDragEnd` reports the `pointerup` (or `pointercancel`) event's own `x`,
 * `y`, `dx` and `dy`, not the last move's. A pending frame is flushed before
 * `onDragEnd`, so the host never ends a drag one frame behind the finger.
 * While a drag runs the host carries a `dragging` attribute, which is where
 * `user-select: none` and a held cursor belong. A host that shares its area
 * with a scroller may also answer `dragYields({ dx, dy })`: true hands that
 * move back to the page, which ends the drag as cancelled and leaves the
 * browser to scroll, rather than holding the page still under the finger.
 * With `multiple: true` every pointer that goes down starts its own drag:
 * each pays its own `pointerId`, its moves are batched per frame per pointer,
 * and its end is reported on its own. That is what an on-screen keyboard needs
 * when typing overlaps presses; without it a second pointer is ignored while
 * a drag runs.
 *
 *   import { defineComponent } from "@lightstart/light";
 *   import { withPointerDrag } from "@lightstart/components/mixins/pointer-drag.js";
 *
 *   export default defineComponent({
 *     mixins: [withPointerDrag({ handle: "[part~=lc-split-pane-divider]", enabled: "resizable" })],
 *     tag: "lc-split-pane",
 *     onDragStart() { this._base = this.offsetWidth; },
 *     onDragMove({ dx }) { this.style.width = `${this._base + dx}px`; },
 *   });
 *
 * Options: `handle` (a selector matched against the event's `composedPath()`
 * up to the host, so `[part~=lc-split-pane-divider]` and
 * `[data-float-handle]` are the same option; omitted means anywhere in the
 * host), `enabled` (a property name read at `pointerdown`, never at connect
 * time, so toggling it arms and disarms the drag), `capture` (default true:
 * `setPointerCapture` on the host, which retargets every later event there;
 * false puts move, up and cancel on `document` for the duration instead, for
 * a drag that has to coexist with a scroller inside it), and `touchFallback`
 * (also drive the gesture from raw touch events, and let the pointer path
 * ignore `pointerType === "touch"`), `mouse` (default true: false leaves a
 * mouse alone, so a touch gesture never costs a desktop its text selection),
 * and `multiple` (default false: true lets every pointer start its own drag
 * at once, each with its own `pointerId`, so overlapping presses stay apart).
 *
 * @param {{ handle?: string, enabled?: string, capture?: boolean, touchFallback?: boolean, mouse?: boolean, multiple?: boolean }} [options]
 */
export const withPointerDrag = ({ handle, enabled, capture = true, touchFallback = false, mouse = true, multiple = false } = {}) =>
  defineMixin({
    props: {
      _drag: /** @type {Prop<DragState | null>} */ (T.object({ reactive: false, defaultValue: null })),
      _dragRaf: T.number({ reactive: false, defaultValue: 0 }),
    },

    connected() {
      const host = /** @type {PointerDragHost} */ (this);
      /** @param {Event} e */
      const onHandle = (e) => {
        if (!handle) return true;
        const path = e.composedPath();
        const host = path.indexOf(this);
        for (const node of host === -1 ? path : path.slice(0, host + 1))
          if (node instanceof Element && node.matches(handle)) return true;
        return false;
      };

      /** @type {Map<number, import("../types.ts").DragState & { time: number }>} */
      const drags = new Map();
      /** @type {Set<number>} */
      const pending = new Set();

      const syncDrag = () => {
        const first = drags.values().next();
        this._drag = first.done ? null : first.value;
        if (first.done) this.removeAttribute("dragging");
        else this.setAttribute("dragging", "");
      };

      /** @param {number} pointerId */
      const flushOne = (pointerId) => {
        if (!pending.delete(pointerId)) return;
        const d = drags.get(pointerId);
        if (!d) return;
        const payload = { dx: d.dx, dy: d.dy, x: d.x, y: d.y, pointerId, time: d.time };
        host.onDragMove?.(payload);
      };

      const flush = () => {
        this._dragRaf = 0;
        for (const pointerId of pending) {
          const d = drags.get(pointerId);
          if (!d) continue;
          const payload = { dx: d.dx, dy: d.dy, x: d.x, y: d.y, pointerId, time: d.time };
          host.onDragMove?.(payload);
        }
        pending.clear();
      };

      /**
       * @param {number} pointerId
       * @param {number} x
       * @param {number} y
       * @param {Event} event
       */
      const begin = (pointerId, x, y, event) => {
        const d = { pointerId, startX: x, startY: y, x, y, dx: 0, dy: 0, time: event.timeStamp };
        drags.set(pointerId, d);
        syncDrag();
        const payload = { x, y, event, pointerId, time: event.timeStamp };
        host.onDragStart?.(payload);
      };

      /**
       * @param {number} pointerId
       * @param {number} x
       * @param {number} y
       * @param {number} time
       */
      const move = (pointerId, x, y, time) => {
        const d = drags.get(pointerId);
        if (!d) return;
        d.x = x;
        d.y = y;
        d.dx = x - d.startX;
        d.dy = y - d.startY;
        d.time = time;
        pending.add(pointerId);
        if (this._dragRaf) return;
        this._dragRaf = requestAnimationFrame(flush);
      };

      /**
       * @param {number} pointerId
       * @param {boolean} cancelled
       * @param {number} [x]
       * @param {number} [y]
       * @param {number} [time]
       */
      const end = (pointerId, cancelled, x, y, time) => {
        const d = drags.get(pointerId);
        if (!d) return;
        flushOne(pointerId);
        drags.delete(pointerId);
        if (pending.size === 0 && this._dragRaf) {
          cancelAnimationFrame(this._dragRaf);
          this._dragRaf = 0;
        }
        const endX = x ?? d.x;
        const endY = y ?? d.y;
        const endTime = time ?? d.time;
        syncDrag();
        const payload = {
          dx: endX - d.startX,
          dy: endY - d.startY,
          x: endX,
          y: endY,
          cancelled,
          pointerId,
          time: endTime,
        };
        host.onDragEnd?.(payload);
      };

      /** @type {(() => void) | null} */
      let detachWindow = null;

      const release = () => {
        detachWindow?.();
        detachWindow = null;
      };

      /**
       * @param {number} pointerId
       * @param {number} x
       * @param {number} y
       * @returns {boolean}
       */
      const yields = (pointerId, x, y) => {
        const d = drags.get(pointerId);
        return Boolean(d && host.dragYields?.({ dx: x - d.startX, dy: y - d.startY }));
      };

      const onPointerMove = /** @type {EventListener} */ ((e) => {
        const point = /** @type {PointerEvent} */ (e);
        if (!drags.has(point.pointerId)) return;
        if (yields(point.pointerId, point.clientX, point.clientY)) {
          end(point.pointerId, true);
          if (drags.size === 0) release();
          return;
        }
        move(point.pointerId, point.clientX, point.clientY, point.timeStamp);
      });

      const onPointerEnd = /** @type {EventListener} */ ((e) => {
        const point = /** @type {PointerEvent} */ (e);
        if (!drags.has(point.pointerId)) return;
        if (capture && this.hasPointerCapture(point.pointerId)) this.releasePointerCapture(point.pointerId);
        end(point.pointerId, e.type === "pointercancel", point.clientX, point.clientY, point.timeStamp);
        if (drags.size === 0) release();
      });

      const onPointerDown = /** @type {EventListener} */ ((e) => {
        const point = /** @type {PointerEvent} */ (e);
        if (!multiple && drags.size > 0) return;
        if (drags.has(point.pointerId)) return;
        if (enabled && !this[enabled]) return;
        if (touchFallback && point.pointerType === "touch") return;
        if (point.pointerType === "mouse" && (!mouse || point.button !== 0)) return;
        if (!onHandle(e)) return;
        e.preventDefault();
        if (capture) this.setPointerCapture(point.pointerId);
        else if (!detachWindow) {
          document.addEventListener("pointermove", onPointerMove);
          document.addEventListener("pointerup", onPointerEnd);
          document.addEventListener("pointercancel", onPointerEnd);
          detachWindow = () => {
            document.removeEventListener("pointermove", onPointerMove);
            document.removeEventListener("pointerup", onPointerEnd);
            document.removeEventListener("pointercancel", onPointerEnd);
          };
        }
        begin(point.pointerId, point.clientX, point.clientY, e);
      });

      this.addEventListener("pointerdown", onPointerDown);
      this.$own(() => this.removeEventListener("pointerdown", onPointerDown));

      if (capture) {
        this.addEventListener("pointermove", onPointerMove);
        this.addEventListener("pointerup", onPointerEnd);
        this.addEventListener("pointercancel", onPointerEnd);
        this.$own(() => {
          this.removeEventListener("pointermove", onPointerMove);
          this.removeEventListener("pointerup", onPointerEnd);
          this.removeEventListener("pointercancel", onPointerEnd);
        });
      }

      if (touchFallback) {
        const TOUCH_ID = -1;
        const onTouchStart = /** @type {EventListener} */ ((e) => {
          const touch = /** @type {TouchEvent} */ (e);
          if (drags.size || touch.touches.length !== 1) return;
          if (enabled && !this[enabled]) return;
          if (!onHandle(e)) return;
          begin(TOUCH_ID, touch.touches[0].clientX, touch.touches[0].clientY, e);
        });
        const onTouchMove = /** @type {EventListener} */ ((e) => {
          const touch = /** @type {TouchEvent} */ (e);
          if (!drags.has(TOUCH_ID)) return;
          const { clientX, clientY } = touch.touches[0];
          if (yields(TOUCH_ID, clientX, clientY)) {
            end(TOUCH_ID, true);
            return;
          }
          touch.preventDefault();
          move(TOUCH_ID, clientX, clientY, e.timeStamp);
        });
        const onTouchEnd = /** @type {EventListener} */ ((e) => {
          const touch = /** @type {TouchEvent} */ (e);
          if (!drags.has(TOUCH_ID)) return;
          const last = touch.changedTouches[0];
          if (last) move(TOUCH_ID, last.clientX, last.clientY, e.timeStamp);
          end(TOUCH_ID, e.type === "touchcancel");
        });
        this.addEventListener("touchstart", onTouchStart, { passive: true });
        this.addEventListener("touchmove", onTouchMove, { passive: false });
        this.addEventListener("touchend", onTouchEnd);
        this.addEventListener("touchcancel", onTouchEnd);
        this.$own(() => {
          this.removeEventListener("touchstart", onTouchStart);
          this.removeEventListener("touchmove", onTouchMove);
          this.removeEventListener("touchend", onTouchEnd);
          this.removeEventListener("touchcancel", onTouchEnd);
        });
      }

      this.$own(() => {
        release();
        if (this._dragRaf) cancelAnimationFrame(this._dragRaf);
        this._dragRaf = 0;
        drags.clear();
        pending.clear();
        this._drag = null;
      });
    },
  });

export default withPointerDrag;
