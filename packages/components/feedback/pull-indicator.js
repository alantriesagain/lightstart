import { html } from "@lightstart/light/html";
import { defineComponent } from "@lightstart/light";
import { lcText } from "../utils/text.js";

const TAG = /** @type {const} */ ("lc-pull-indicator");
const DOTS = [0, 1, 2, 3, 4];

/**
 * The hint a pull to refresh draws above the list. It holds no gesture; a
 * host with `withPullToRefresh` hands it `pull` and `refreshing`, and moves
 * itself with a transform. Nothing here changes height per frame: the default
 * look reveals a spinner knob with a transform, and `variant="line"` grows a
 * thin line from the centre with `scaleX`, in the text colour, turning the
 * accent once a release would refresh. While refreshing the line becomes five
 * travelling dots. `prefers-reduced-motion` keeps the line at full width and
 * gives it a quiet pulse instead.
 *
 *   <lc-pull-indicator variant="line" .pull=${this.pullY} ?refreshing=${this.refreshing}></lc-pull-indicator>
 *
 * The look reads `--lc-pull-color`, `--lc-pull-ready-color`,
 * `--lc-pull-thickness` and `--lc-pull-dot-size`.
 */
export default defineComponent({
  tag: "lc-pull-indicator",
  style: true,
  props: {
    pull: 0,
    threshold: 64,
    refreshing: false,
    variant: "spinner",
  },

  willUpdate() {
    this.toggleAttribute("ready", this.pull >= this.threshold && !this.refreshing);
    this.toggleAttribute("open", this.pull > 0 && !this.refreshing);
    this.toggleAttribute("refreshing", this.refreshing);
    this.toggleAttribute("reduced", Boolean(globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches));
  },

  render() {
    const ready = this.pull >= this.threshold;
    const progress = this.threshold > 0 ? Math.min(1, Math.max(0, this.pull / this.threshold)) : 1;
    const distance = Math.max(0, this.pull);
    const label = this.refreshing ? lcText(TAG, "refreshing") : ready ? lcText(TAG, "release") : lcText(TAG, "pull");
    const style = `--lc-pull-indicator-pull:${distance}px;--lc-pull-indicator-progress:${progress}`;

    if (this.variant === "line")
      return html`
        <div class="lc-pull-indicator-band lc-pull-indicator-line-band" role="status" aria-live="polite"
          aria-label=${label} style=${style}>
          <span class="lc-pull-indicator-line"></span>
          <span class="lc-pull-indicator-dots" aria-hidden="true">
            ${DOTS.map((index) => html`<span class="lc-pull-indicator-dot" style=${`--lc-pull-dot-index:${index}`}></span>`)}
          </span>
        </div>
      `;

    return html`
      <div class="lc-pull-indicator-band" role="status" aria-live="polite" aria-label=${label} style=${style}>
        ${this.refreshing || this.pull > 0
          ? html`<span class="lc-pull-indicator-knob">
              ${this.refreshing ? html`<lc-spinner size="sm"></lc-spinner>` : html`<lc-icon name="arrow-down" size="16"></lc-icon>`}
            </span>`
          : ""}
      </div>
    `;
  },
});
