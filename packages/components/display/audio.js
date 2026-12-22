import { html, nothing } from "@lightstart/light/html";
import T from "@lightstart/light/types";
import { defineComponent } from "@lightstart/light";
import { barsOf, spoken } from "../utils/audio-bars.js";
import { lcText } from "../utils/text.js";

/** @import { Prop } from "../types.ts" */

const BARS = 32;
const RATES = [1, 1.5, 2];

/** @type {{ pause: () => void } | null} */
let playing = null;

export default defineComponent({
  tag: "lc-audio",
  style: true,
  icons: ["play", "pause", "circle-alert"],
  props: {
    src: T.string({ defaultValue: "", attribute: false }),
    duration: 0,
    levels: /** @type {Prop<number[]>} */ (T.array({ defaultValue: [] })),
    state: T.string({ defaultValue: "", enum: ["", "loading", "failed"] }),
    label: "",
    _at: 0,
    _length: 0,
    _on: false,
    _broken: false,
    _rate: 1,
    _wanted: T.boolean({ reactive: false, defaultValue: false }),
    _sound: /** @type {Prop<HTMLAudioElement | null>} */ (T.object({ reactive: false, attribute: false, defaultValue: null })),
    _held: T.string({ reactive: false, defaultValue: "" }),
  },
  events: {
    "audio-need": T.object({}),
    "audio-play": T.object({}),
    "audio-end": T.object({}),
  },

  updated() {
    if (this.state === "failed") this._wanted = false;
    if (this._held !== this.src) this._drop();
    if (this._wanted && this.src) this._start();
  },

  disconnected() {
    this._drop();
  },

  _drop() {
    const sound = this._sound;
    this._sound = null;
    this._held = this.src;
    if (sound === null) return;
    sound.pause();
    sound.removeAttribute("src");
    this._on = false;
    this._at = 0;
    this._length = 0;
    if (playing === sound) playing = null;
  },

  _open() {
    if (this._sound !== null) return this._sound;
    const sound = new Audio(this.src);
    this._sound = sound;
    this._held = this.src;
    this._broken = false;
    const mine = (/** @type {() => void} */ run) => () => {
      if (this._sound === sound) run();
    };
    sound.addEventListener("timeupdate", mine(() => { this._at = sound.currentTime; }));
    sound.addEventListener("durationchange", mine(() => { this._length = Number.isFinite(sound.duration) ? sound.duration : 0; }));
    sound.addEventListener("play", mine(() => { this._on = true; }));
    sound.addEventListener("pause", mine(() => { this._on = false; }));
    sound.addEventListener("error", mine(() => { this._fail(); }));
    sound.addEventListener("ended", mine(() => {
      this._on = false;
      this._at = 0;
      sound.currentTime = 0;
      this.$emit("audio-end", {});
    }));
    return sound;
  },

  _fail() {
    this._drop();
    this._broken = true;
  },

  _start() {
    this._wanted = false;
    const sound = this._open();
    if (playing !== sound) playing?.pause();
    playing = sound;
    if (this._at > 0 && sound.currentTime === 0) sound.currentTime = this._at;
    sound.playbackRate = this._rate;
    sound.play().then(() => this.$emit("audio-play", {}), (error) => {
      if (this._sound === sound && error?.name !== "AbortError") this._fail();
    });
  },

  _press() {
    if (this._on) {
      this._sound?.pause();
      return;
    }
    if (this.src) {
      this._start();
      return;
    }
    this._wanted = true;
    this._broken = false;
    if (this.state !== "loading") this.$emit("audio-need", {});
  },

  /** @param {Event} event */
  _seek(event) {
    const to = Number(/** @type {HTMLInputElement} */ (event.target).value);
    this._at = to;
    if (this._sound !== null) this._sound.currentTime = to;
  },

  _faster() {
    this._rate = RATES[(RATES.indexOf(this._rate) + 1) % RATES.length];
    if (this._sound !== null) this._sound.playbackRate = this._rate;
  },

  render() {
    const total = this._length || this.duration;
    const failed = this._broken || this.state === "failed";
    const loading = this.state === "loading" && !failed;
    const reached = total > 0 ? Math.min(1, this._at / total) : 0;
    const bars = barsOf(this.levels, BARS);
    const name = this.label || lcText("lc-audio", "label");
    const action = lcText("lc-audio", failed ? "retry" : this._on ? "pause" : "play");
    return html`
      <button
        type="button"
        part="lc-audio-button"
        aria-label=${`${action}: ${name}`}
        aria-busy=${loading ? "true" : nothing}
        data-state=${failed ? "failed" : loading ? "loading" : this._on ? "on" : "off"}
        @click=${this._press}
      >${loading
        ? html`<span part="lc-audio-spinner" aria-hidden="true"></span>`
        : html`<lc-icon name=${this._on ? "pause" : "play"} size="20"></lc-icon>`}</button>
      <div part="lc-audio-body">
        <div part="lc-audio-track">
          <div part="lc-audio-bars" aria-hidden="true">
            ${bars.map((level, i) => html`<span
              part="lc-audio-bar"
              ?data-heard=${reached > 0 && i / bars.length <= reached}
              style=${`--lc-audio-bar-level: ${level}`}
            ></span>`)}
          </div>
          <input
            type="range"
            part="lc-audio-seek"
            min="0"
            max=${total}
            step="0.1"
            .value=${String(this._at)}
            aria-label=${name}
            aria-valuetext=${lcText("lc-audio", "position", { at: spoken(this._at), total: spoken(total) })}
            ?disabled=${total <= 0}
            @input=${this._seek}
          >
        </div>
        <div part="lc-audio-foot">
          ${failed
            ? html`<span part="lc-audio-failed" role="status">${lcText("lc-audio", "failed")}</span>`
            : html`<span part="lc-audio-time">${spoken(this._on || this._at > 0 ? this._at : total)}</span>`}
          ${this._on || this._rate !== 1
            ? html`<button type="button" part="lc-audio-rate" aria-label=${lcText("lc-audio", "speed", { rate: this._rate })} @click=${this._faster}>${this._rate}×</button>`
            : nothing}
        </div>
      </div>
    `;
  },
});

/**
 * Audio Component
 *
 * @component
 * @category display
 * @tag lc-audio
 *
 * A short recording with its button, its shape and its length: a voice message, a memo.
 * `levels` (any numbers, any count) draws the shape; without them the bars are level. `duration`,
 * in seconds, shows before the sound is there. Leave `src` empty until it is wanted: a press emits
 * `audio-need`, and the sound plays as soon as `src` arrives. Meanwhile `state` may be `loading`, or
 * `failed` when it could not be had; the next press asks again. Starting one stops any other. The
 * bars are a slider to move through the sound, and a second button steps through 1×, 1.5× and 2×
 * while it plays.
 *
 * @part button - Play, pause, or try again
 * @part spinner - What the button holds while the sound is fetched
 * @part body - The bars and the line under them
 * @part track - The bars with the slider over them
 * @part bars - The shape of the sound
 * @part bar - One bar; `data-heard` once it was played
 * @part seek - The slider over the bars
 * @part foot - The line under the bars
 * @part time - The length, or how far it has played
 * @part failed - What it says when the sound cannot be played
 * @part rate - The speed button
 *
 * @example
 * ```html
 * <lc-audio label="Voice message" duration="12" .levels=${[4, 30, 62, 41, 12]} .src=${url}></lc-audio>
 * ```
 */
