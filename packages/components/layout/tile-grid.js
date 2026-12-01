import { html } from "@lightstart/light/html";
import T from "@lightstart/light/types";
import { defineComponent } from "@lightstart/light";
import { depthOf, fitTiles, measureGrid, packTiles } from "../utils/tile-grid.js";

const SIZE_ATTRIBUTES = ["data-cols", "data-steps", "data-priority"];

/**
 * @param {string | undefined} value
 * @param {number} fallback
 */
const count = (value, fallback) => {
  const parsed = Number.parseInt(value ?? "", 10);
  return Number.isFinite(parsed) ? parsed : fallback;
};

export default defineComponent({
  tag: "lc-tile-grid",
  style: true,
  props: {
    columns: 4,
    gap: 6,
    fit: false,
    dockSteps: 1,
    _last: T.string({ reactive: false, attribute: false, defaultValue: "" }),
    _watchMembers: /** @type {import("../types.ts").Prop<(() => void) | null>} */ (T.function({ reactive: false, attribute: false, defaultValue: null })),
  },
  events: {
    "grid-layout": T.object({}),
  },

  connected() {
    const relayout = () => this._layout();
    const resize = new ResizeObserver(relayout);
    resize.observe(this);
    const sizes = new MutationObserver(relayout);
    sizes.observe(this, { attributes: true, subtree: true, attributeFilter: [...SIZE_ATTRIBUTES, "hidden"] });
    /** @type {MutationObserver | null} */
    let members = null;
    this.$own(() => {
      resize.disconnect();
      sizes.disconnect();
      members?.disconnect();
    });
    this._watchMembers = () => {
      members?.disconnect();
      members = new MutationObserver(relayout);
      for (const slot of this.querySelectorAll(":scope > [part~=lc-tile-grid-container] > slot")) members.observe(slot, { childList: true });
    };
  },

  updated() {
    this._watchMembers?.();
    this._layout();
  },

  _layout() {
    const container = /** @type {HTMLElement | null} */ (this.querySelector(":scope > [part~=lc-tile-grid-container]"));
    if (container === null) return;
    const columns = Math.max(1, this.columns);
    const gap = Math.max(0, this.gap);
    const tiles = /** @type {HTMLElement[]} */ ([...container.querySelectorAll(":scope > slot:not([name]) > *")]).filter((el) => !el.hidden);
    const dock = /** @type {HTMLElement[]} */ ([...container.querySelectorAll(':scope > slot[name="dock"] > *')]).filter((el) => !el.hidden);
    const box = getComputedStyle(this);
    const width = this.clientWidth - parseFloat(box.paddingLeft) - parseFloat(box.paddingRight);
    const height = this.clientHeight - parseFloat(box.paddingTop) - parseFloat(box.paddingBottom);
    const { unit, step, steps } = measureGrid(width, height, columns, gap);
    const dockRows = dock.length > 0 ? Math.max(1, this.dockSteps) : 0;
    const specs = tiles.map((el) => ({
      el,
      cols: count(el.dataset.cols, 1),
      steps: count(el.dataset.steps, 2),
      priority: count(el.dataset.priority, 0),
    }));
    const kept = this.fit ? fitTiles(specs, Math.max(0, steps - dockRows), columns) : specs;
    const placed = packTiles(kept, columns);
    for (const spec of specs) spec.el.toggleAttribute("data-grid-out", !kept.includes(spec));
    for (const tile of placed) {
      tile.el.style.gridColumn = `${tile.col + 1} / span ${tile.cols}`;
      tile.el.style.gridRow = `${tile.row + 1} / span ${tile.steps}`;
    }
    const rows = this.fit ? Math.max(steps, depthOf(placed) + dockRows) : depthOf(placed) + dockRows;
    for (const el of dock) {
      el.style.gridColumn = "1 / -1";
      el.style.gridRow = `${rows - dockRows + 1} / span ${dockRows}`;
    }
    container.style.gap = `${gap}px`;
    container.style.gridTemplateColumns = `repeat(${columns}, minmax(0, 1fr))`;
    container.style.gridTemplateRows = rows > 0 ? `repeat(${rows}, ${Math.max(0, step - gap)}px)` : "";
    container.style.setProperty("--lc-tile-grid-unit", `${unit}px`);
    container.style.setProperty("--lc-tile-grid-step", `${step}px`);
    const detail = { unit, step, steps, rows, shown: placed.length, out: specs.length - kept.length };
    const key = JSON.stringify(detail);
    if (key === this._last) return;
    this._last = key;
    this.$emit("grid-layout", detail);
  },

  render() {
    return html`
      <div part="lc-tile-grid-container" class="grid">
        <slot></slot>
        <slot name="dock"></slot>
      </div>
    `;
  },
});

/**
 * Tile Grid Component
 *
 * @component
 * @category layout
 * @tag lc-tile-grid
 *
 * A grid of square units for tiles. The unit is a column's width; a row is a step, half a unit,
 * so a short strip takes one step and a square tile two. Each child names its size in
 * `data-cols` and `data-steps` (1 and 2 when left out) and its `data-priority` (0); the grid packs
 * them densely, top to bottom and left to right, and places each one explicitly. With `fit`, the
 * grid keeps to its own height and takes the lowest-priority tiles out until the rest fit (they get
 * `data-grid-out`). Children in the `dock` slot span the last `dock-steps` rows. The unit and the
 * step are on the container as `--lc-tile-grid-unit` and `--lc-tile-grid-step`, and each change
 * of the layout is a `grid-layout` event with `{ unit, step, steps, rows, shown, out }`.
 *
 * @example
 * ```html
 * <lc-tile-grid columns="4" gap="6">
 *   <div data-cols="2" data-steps="4" data-priority="9">Person</div>
 *   <div data-cols="2" data-steps="4" data-priority="9">Messages</div>
 *   <div data-cols="4" data-steps="1" data-priority="7">Now playing</div>
 *   <div data-priority="5">App</div>
 *   <div slot="dock">Search</div>
 * </lc-tile-grid>
 * ```
 *
 * @part lc-tile-grid-container - The grid holding the tiles and the dock
 * @slot - The tiles
 * @slot dock - What spans the last rows: a search field, a row of actions
 * @fires grid-layout - The measured unit, step and rows, and how many tiles are shown and out
 * @cssprop --lc-tile-grid-unit - A unit square's side, set by the grid
 * @cssprop --lc-tile-grid-step - A step, half a unit and half a gap, set by the grid
 */
