import { defineMixin } from "@lightstart/light";

/** @import { KeyTapHost } from "../types.ts" */

/**
 * @lightstart/components/mixins/key-tap
 *
 * A modifier key tapped alone. It watches `key` on `document` and calls the
 * host once when that key goes down and comes back up with no other key
 * between, so Meta+L or Meta+Tab is not a tap while a bare Meta is. `key` is
 * an `event.key` value such as `"Meta"`, `"Alt"`, `"Control"` or `"Shift"`.
 * A desktop shell uses it to toggle its Start menu on a lone Super: the
 * modifier bringing up a shortcut is not the modifier being pressed.
 *
 *   import { defineComponent } from "@lightstart/light";
 *   import { withKeyTap } from "@lightstart/components/mixins/key-tap.js";
 *
 *   export default defineComponent({
 *     mixins: [withKeyTap({ key: "Meta", enabled: "onDesktop" })],
 *     tag: "lc-desktop-shell",
 *     onKeyTap(event) { this.toggleStartMenu(event); },
 *   });
 *
 * Options: `key` (the `event.key` to watch), `onTap` (the host method to call,
 * default `"onKeyTap"`, handed the keyup event), and `enabled` (a property
 * name read at keyup, as `withSwipeThreshold` does, so a host can leave the
 * tap to another mode). It listens on `document` in the capture phase while
 * the host is connected, ignores repeats, and releases both listeners with
 * the component.
 *
 * @param {{ key: string, onTap?: string, enabled?: string }} options
 */
export const withKeyTap = ({ key, onTap = "onKeyTap", enabled }) =>
  defineMixin({
    connected() {
      const host = /** @type {KeyTapHost & Record<string, unknown>} */ (this);
      let pressed = false;

      /** @param {KeyboardEvent} e */
      const onDown = (e) => {
        if (e.key !== key) {
          pressed = false;
          return;
        }
        if (!e.repeat) pressed = true;
      };

      /** @param {KeyboardEvent} e */
      const onUp = (e) => {
        if (e.key !== key) return;
        const tapped = pressed && !e.repeat;
        pressed = false;
        if (!tapped) return;
        if (enabled && !host[enabled]) return;
        const handler = host[onTap];
        if (typeof handler === "function") handler.call(host, e);
      };

      document.addEventListener("keydown", onDown, true);
      document.addEventListener("keyup", onUp, true);
      this.$own(() => {
        document.removeEventListener("keydown", onDown, true);
        document.removeEventListener("keyup", onUp, true);
      });
    },
  });

export default withKeyTap;
