import { html } from "@lightstart/light/html";

const face = "height:100%;box-sizing:border-box;padding:10px;color:#fff;font-size:13px;display:flex;align-items:flex-end";

export default {
  description: "A tile with two faces that turns over, as Windows Phone's live tiles did.",
  preview: () => html`
    <lc-live-tile flipped style="width:120px;height:120px">
      <div style="${face};background:#13747d">Messages</div>
      <div slot="back" style="${face};background:#0abfbc">Ana: see you at 8</div>
    </lc-live-tile>
  `,
  examples: [
    {
      title: "Turn it",
      render: () => html`
        <lc-live-tile style="width:160px;height:160px" @click=${(/** @type {Event} */ e) => /** @type {HTMLElement & { turn: () => boolean }} */ (e.currentTarget).turn()}>
          <div style="${face};background:#13747d">Messages · tap to turn</div>
          <div slot="back" style="${face};background:#0abfbc">Ana: see you at 8</div>
        </lc-live-tile>
      `,
    },
    {
      title: "About the horizontal axis",
      render: () => html`
        <lc-live-tile axis="x" flipped style="width:160px;height:80px">
          <div style="${face};background:#29221f">Night Lines</div>
          <div slot="back" style="${face};background:#f26b78">The Static Field</div>
        </lc-live-tile>
      `,
    },
  ],
};
