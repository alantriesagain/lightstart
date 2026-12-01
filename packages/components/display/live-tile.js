import { html } from "@lightstart/light/html";
import T from "@lightstart/light/types";
import { defineComponent } from "@lightstart/light";

export default defineComponent({
  tag: "lc-live-tile",
  style: true,
  props: {
    flipped: false,
    axis: T.string({ defaultValue: "y", enum: ["x", "y"] }),
  },
  events: {
    turn: T.boolean(),
  },

  /** @param {{ changedProps: Map<string, unknown> }} arg */
  updated({ changedProps }) {
    if (changedProps.has("flipped") && changedProps.get("flipped") !== undefined) this.$emit("turn", this.flipped);
  },

  get canTurn() {
    const back = this.querySelector(':scope > [part~=lc-live-tile-back] > slot[name="back"]');
    return back !== null && back.childElementCount + (back.textContent?.trim() ? 1 : 0) > 0;
  },

  turn() {
    if (!this.canTurn) return false;
    this.flipped = !this.flipped;
    return true;
  },

  render() {
    const turned = this.flipped ? " turned" : "";
    return html`
      <div part="lc-live-tile-front" class=${"face front" + turned} data-axis=${this.axis} aria-hidden=${this.flipped ? "true" : "false"}>
        <slot></slot>
      </div>
      <div part="lc-live-tile-back" class=${"face back" + turned} data-axis=${this.axis} aria-hidden=${this.flipped ? "false" : "true"}>
        <slot name="back"></slot>
      </div>
    `;
  },
});

/**
 * Live Tile Component
 *
 * @component
 * @category display
 * @tag lc-live-tile
 *
 * A tile with two faces that turns over, as Windows Phone's live tiles did. The children are the
 * front; what is in the `back` slot is the other side. Setting `flipped` turns it about the
 * vertical axis (`axis="x"` about the horizontal one), and `turn()` turns it when it has a back.
 * Which tile turns when is the page's: a Start screen turns one at a time on its own schedule. The
 * hidden face is `aria-hidden`, and with reduced motion the faces swap without the turn.
 *
 * @example
 * ```html
 * <lc-live-tile style="width:160px;height:160px">
 *   <div>Messages</div>
 *   <div slot="back">Ana: see you at 8</div>
 * </lc-live-tile>
 * ```
 *
 * @part lc-live-tile-front - The face shown first, holding the children
 * @part lc-live-tile-back - The other side, holding the back slot
 * @slot - The front
 * @slot back - The back
 * @fires turn - The tile turned; true when its back now shows
 * @cssprop --lc-live-tile-duration - How long a turn takes (600ms)
 * @cssprop --lc-live-tile-easing - The turn's curve
 * @cssprop --lc-live-tile-perspective - The depth of the turn (600px)
 */
