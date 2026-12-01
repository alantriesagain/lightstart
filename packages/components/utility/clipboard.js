import { html } from "@lightstart/light/html";
import T from "@lightstart/light/types";
import { defineComponent } from "@lightstart/light";
import { lcText } from "../utils/text.js";

const TAG = "lc-clipboard";

/**
 * Clipboard Component
 *
 * @component
 * @category utility
 * @tag lc-clipboard
 *
 * A button that copies a text and says so for a moment.
 *
 * @example
 * ```html
 * <lc-clipboard text="npm install @lightstart/light"></lc-clipboard>
 * <lc-clipboard text="<lc-button></lc-button>" icon-only></lc-clipboard>
 * ```
 */
export default defineComponent({
  tag: "lc-clipboard",
  icons: ["copy", "check"],
  style: true,
  props: {
    text: "",
    label: "",
    copiedLabel: "",
    failedLabel: "",
    iconOnly: T.boolean(),
    size: T.string({ defaultValue: "sm", enum: ["xs", "sm", "md"] }),
    timeout: 1400,
    copied: T.boolean(),
    failed: T.boolean(),
    _timer: T.number({ defaultValue: 0, reactive: false }),
  },
  events: {
    copy: T.object(),
    error: T.object(),
  },
  async _copy() {
    clearTimeout(this._timer);
    this.copied = false;
    this.failed = false;
    const written = await this._write();
    if (!written) {
      this.failed = true;
      this.$emit("error", { text: this.text });
      this._timer = window.setTimeout(() => {
        this.failed = false;
      }, this.timeout);
      return;
    }
    this.copied = true;
    this.$emit("copy", { text: this.text });
    this._timer = window.setTimeout(() => {
      this.copied = false;
    }, this.timeout);
  },
  async _write() {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(this.text);
        return true;
      }
    } catch {
      return this._legacyCopy();
    }
    return this._legacyCopy();
  },
  _legacyCopy() {
    const field = document.createElement("textarea");
    field.value = this.text;
    field.setAttribute("readonly", "");
    field.style.position = "fixed";
    field.style.top = "-1000px";
    field.style.opacity = "0";
    document.body.append(field);
    field.select();
    let copied = false;
    try {
      copied = document.execCommand("copy");
    } catch {
      copied = false;
    }
    field.remove();
    return copied;
  },
  disconnected() {
    clearTimeout(this._timer);
  },
  render() {
    const label = this.failed
      ? this.failedLabel || lcText(TAG, "failed")
      : this.copied
        ? this.copiedLabel || lcText(TAG, "copied")
        : this.label || lcText(TAG, "copy");
    return html`
      <lc-button
        class="clipboard-button"
        ghost
        size=${this.size}
        icon=${this.copied ? "check" : "copy"}
        ?icon-only=${this.iconOnly}
        title=${label}
        aria-label=${label}
        @click=${this._copy}
      >${this.iconOnly ? "" : label}</lc-button>
    `;
  },
});
