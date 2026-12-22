import { html, nothing } from "@lightstart/light/html";
import T from "@lightstart/light/types";
import { defineComponent } from "@lightstart/light";
import { withOverlay } from "@lightstart/components/mixins/overlay.js";
import { withPointerDrag } from "@lightstart/components/mixins/pointer-drag.js";
import { lcText } from "../utils/text.js";
import { WHOLE, about, kept } from "../utils/zoom.js";

/** @import { Prop } from "../types.ts" */
/** @import { Zoom } from "../utils/zoom.js" */

const TAP_MS = 300;
const TAP_PX = 10;
const CLOSE_PX = 110;
const CLOSER = 2.5;

export default defineComponent({
  mixins: [
    withOverlay({ dismissible: false, restoreFocus: false }),
    withPointerDrag({ handle: "[part~=lc-image-viewer-stage]", multiple: true }),
  ],
  tag: "lc-image-viewer",
  style: true,
  icons: ["x"],
  props: {
    open: false,
    src: "",
    preview: "",
    label: "",
    state: T.string({ defaultValue: "", enum: ["", "loading", "failed"] }),
    _zoom: /** @type {Prop<Zoom>} */ (T.object({ reactive: false, defaultValue: WHOLE })),
    _held: /** @type {Prop<Map<number, { x: number, y: number }>>} */ (T.object({ reactive: false, defaultValue: null })),
    _pinched: T.boolean({ reactive: false, defaultValue: false }),
    _tapped: T.number({ reactive: false, defaultValue: 0 }),
  },
  events: {
    "viewer-close": T.object({}),
    "viewer-retry": T.object({}),
  },
  connected() {
    this._held = new Map();
  },
  firstUpdated() {
    this._show();
  },
  /** @param {{ changedProps: Map<string, unknown> }} arg */
  updated({ changedProps }) {
    if (changedProps.has("open")) this._show();
  },
  _show() {
    const dialog = this.querySelector("dialog");
    if (!dialog || dialog.open === this.open) return;
    if (this.open) {
      this._held.clear();
      this._place(WHOLE);
      dialog.showModal();
    } else dialog.close();
  },
  _close() {
    this.$emit("viewer-close", {});
  },
  _retry() {
    this.$emit("viewer-retry", {});
  },
  /** @param {Event} event */
  _cancel(event) {
    event.preventDefault();
    this._close();
  },
  _picture() {
    return /** @type {HTMLImageElement | null} */ (this.querySelector("[part~=lc-image-viewer-image]"));
  },
  _box() {
    const stage = this.querySelector("[part~=lc-image-viewer-stage]");
    return stage ? stage.getBoundingClientRect() : new DOMRect();
  },
  /** @param {Zoom} zoom @param {number} [pulled] how far a whole picture is pulled down */
  _place(zoom, pulled = 0) {
    this._zoom = zoom;
    const picture = this._picture();
    if (picture) picture.style.transform = `translate(${zoom.x}px, ${zoom.y + pulled}px) scale(${zoom.scale})`;
    this.style.setProperty("--lc-image-viewer-pulled", String(Math.min(1, Math.abs(pulled) / 400)));
  },
  /** @param {Zoom} zoom */
  _keep(zoom) {
    const picture = this._picture();
    if (picture) this._place(kept(zoom, { width: picture.offsetWidth, height: picture.offsetHeight }, this._box()));
  },
  /** @param {number} x @param {number} y */
  _fromMiddle(x, y) {
    const box = this._box();
    return { x: x - box.left - box.width / 2, y: y - box.top - box.height / 2 };
  },
  /** @param {{ x: number, y: number, pointerId: number }} at */
  onDragStart({ x, y, pointerId }) {
    if (this._held.size === 0) this._pinched = false;
    this._held.set(pointerId, { x, y });
    if (this._held.size > 1) this._pinched = true;
  },
  /** @param {{ dx: number, dy: number, x: number, y: number, pointerId: number }} at */
  onDragMove({ dx, dy, x, y, pointerId }) {
    const was = this._held.get(pointerId);
    if (!was) return;
    const other = [...this._held].find(([id]) => id !== pointerId)?.[1];
    this._held.set(pointerId, { x, y });
    if (other) {
      const before = Math.max(1, Math.hypot(was.x - other.x, was.y - other.y));
      const now = Math.hypot(x - other.x, y - other.y);
      const moved = { ...this._zoom, x: this._zoom.x + (x - was.x) / 2, y: this._zoom.y + (y - was.y) / 2 };
      this._keep(about(moved, moved.scale * now / before, this._fromMiddle((x + other.x) / 2, (y + other.y) / 2)));
    } else if (this._zoom.scale > 1)
      this._keep({ ...this._zoom, x: this._zoom.x + x - was.x, y: this._zoom.y + y - was.y });
    else if (!this._pinched && Math.abs(dy) > Math.abs(dx)) this._place(WHOLE, dy);
  },
  /** @param {{ dx: number, dy: number, x: number, y: number, cancelled: boolean, pointerId: number, time: number }} at */
  onDragEnd({ dx, dy, x, y, cancelled, pointerId, time }) {
    this._held.delete(pointerId);
    if (this._held.size > 0 || this._pinched) return;
    if (Math.hypot(dx, dy) < TAP_PX) {
      if (!cancelled) this._tap(x, y, time);
      return;
    }
    if (this._zoom.scale > 1) return;
    if (!cancelled && Math.abs(dy) > CLOSE_PX && Math.abs(dy) > Math.abs(dx)) this._close();
    this._place(WHOLE);
  },
  /** @param {number} x @param {number} y @param {number} time */
  _tap(x, y, time) {
    const twice = this._tapped > 0 && time - this._tapped < TAP_MS;
    this._tapped = twice ? 0 : time;
    if (twice) this._keep(this._zoom.scale > 1 ? WHOLE : about(this._zoom, CLOSER, this._fromMiddle(x, y)));
  },
  /** @param {WheelEvent} event */
  _wheel(event) {
    event.preventDefault();
    this._keep(about(this._zoom, this._zoom.scale * Math.exp(-event.deltaY / 300), this._fromMiddle(event.clientX, event.clientY)));
  },
  render() {
    const shown = this.src || this.preview;
    const loading = this.state === "loading" && !this.src;
    return html`
      <dialog part="lc-image-viewer-dialog" aria-label=${this.label || lcText("lc-image-viewer", "label")} @cancel=${this._cancel}>
        <div part="lc-image-viewer-stage" @wheel=${this._wheel}>
          ${shown ? html`<img part="lc-image-viewer-image" src=${shown} alt=${this.label} draggable="false" ?data-waiting=${!this.src}>` : nothing}
        </div>
        ${loading ? html`<span part="lc-image-viewer-spinner" role="status" aria-label=${lcText("lc-image-viewer", "loading")}></span>` : nothing}
        ${this.state === "failed" && !this.src
          ? html`<button type="button" part="lc-image-viewer-retry" @click=${this._retry}>${lcText("lc-image-viewer", "retry")}</button>`
          : nothing}
        <button type="button" part="lc-image-viewer-close" aria-label=${lcText("lc-image-viewer", "close")} @click=${this._close}><lc-icon name="x"></lc-icon></button>
      </dialog>
    `;
  },
});

/**
 * Image Viewer Component
 *
 * @component
 * @category overlay
 * @tag lc-image-viewer
 *
 * One picture alone over the whole screen, whole at first: pinch, double-tap or the wheel to zoom
 * where the fingers are, drag to move around, pull it down (or up) to close. `open` is the host's:
 * the close button, Escape and the pull emit `viewer-close`, and it closes when `open` goes. While
 * `src` is not there yet it draws `preview`, a small copy, with `state` as `loading`, or `failed` with a
 * button that emits `viewer-retry`.
 *
 * @part dialog - The screen behind the picture
 * @part stage - Where the picture is moved
 * @part image - The picture; `data-waiting` while it is the small copy
 * @part spinner - What turns while the picture is fetched
 * @part retry - The button when it could not be had
 * @part close - The close button
 *
 * @example
 * ```html
 * <lc-image-viewer ?open=${open} src=${url} preview=${small} label="Photo from Ana" @viewer-close=${close}></lc-image-viewer>
 * ```
 */
