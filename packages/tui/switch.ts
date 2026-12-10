/**
 * @file A switch: an on or off mark and its label. Space, Enter and a left press toggle it. The
 * label may come first. It emits `change` with the new checked state, for a template handler, and
 * calls `onChange`, for code that constructs it directly.
 */
import { View, define, html } from "@lightstart/light/native/tui";
import type { KeyEvent, MouseEvent } from "@lightstart/light/native/tui";
import { glyphs } from "./glyphs.ts";
import { palette } from "./palette.ts";

export class Switch extends View {
  checked = this.prop("checked", false);
  label = this.prop("label", "");
  labelFirst = this.prop("labelfirst", false);
  disabled = this.prop("disabled", false);
  onChange: ((checked: boolean) => void) | null;

  constructor() {
    super();
    this.onChange = null;
  }

  private toggle(): void {
    if (this.disabled.value) return;
    const next = !this.checked.value;
    this.checked.value = next;
    this.$emit("change", next);
    if (this.onChange !== null) this.onChange(next);
  }

  key(e: KeyEvent): boolean {
    if (this.disabled.value) return false;
    if (e.key === "enter" || e.key === " " || e.typed(" ")) {
      this.toggle();
      return true;
    }
    return false;
  }

  private press(e: MouseEvent): void {
    if (e.button !== 0) return;
    this.toggle();
  }

  override render(): unknown {
    const disabled = this.disabled.value;
    const on = this.checked.value;
    const mark = on ? glyphs.switchOn : glyphs.switchOff;
    const markFg = disabled ? palette.dim : on ? palette.link : palette.dim;
    const labelFg = disabled ? palette.dim : palette.paneText;
    const bold = on && !disabled;
    const sw = html`<text fg=${markFg} bold=${bold}>${mark}</text>`;
    return html`<box direction="row" @mousedown=${(e: MouseEvent) => this.press(e)}>${this.labelFirst.value
      ? html`<text fg=${labelFg}>${this.label.value + " "}</text>${sw}`
      : html`${sw}<text fg=${labelFg}>${" " + this.label.value}</text>`}</box>`;
  }
}

define("tui-switch", Switch);
