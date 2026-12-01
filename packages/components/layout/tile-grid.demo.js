import { html } from "@lightstart/light/html";

/**
 * @param {number} cols
 * @param {number} steps
 * @param {string} label
 * @param {string} color
 * @param {number} [priority]
 */
const tile = (cols, steps, label, color, priority = 0) => html`
  <div data-cols=${cols} data-steps=${steps} data-priority=${priority}
    style="background:${color};color:#fff;padding:6px;font-size:12px;display:flex;align-items:flex-end">${label}</div>`;

export default {
  description: "Square units for tiles: a short strip is one step, a square two, and the grid packs them densely.",
  preview: () => html`
    <lc-tile-grid style="width:200px">
      ${tile(2, 4, "Person", "#13747d", 9)}${tile(2, 4, "Messages", "#0abfbc", 9)}
      ${tile(4, 1, "Now playing", "#29221f", 7)}${tile(1, 2, "Files", "#f26b78")}${tile(1, 2, "Web", "#13747d")}
    </lc-tile-grid>
  `,
  examples: [
    {
      title: "Packed densely",
      render: () => html`
        <lc-tile-grid style="width:328px">
          ${tile(2, 4, "Person", "#13747d", 9)}${tile(2, 4, "Messages", "#0abfbc", 9)}
          ${tile(4, 4, "Today", "#f26b78", 9)}${tile(4, 1, "Now playing", "#29221f", 7)}
          ${tile(1, 2, "Browser", "#0abfbc", 6)}${tile(1, 2, "Runs", "#13747d", 6)}${tile(2, 2, "Suggested", "#0abfbc", 6)}
          ${tile(1, 2, "Files", "#f26b78", 4)}${tile(1, 2, "Workshop", "#13747d", 4)}
          <div slot="dock" style="background:#29221f;color:#fff;padding:6px;font-size:12px">Search or ask</div>
        </lc-tile-grid>
      `,
    },
    {
      title: "Fitted to a short screen",
      render: () => html`
        <lc-tile-grid fit style="width:328px;height:300px;outline:1px dashed #999">
          ${tile(2, 4, "Person", "#13747d", 9)}${tile(2, 4, "Messages", "#0abfbc", 9)}
          ${tile(4, 4, "Today", "#f26b78", 9)}${tile(4, 1, "Now playing", "#29221f", 7)}
          ${tile(1, 2, "Browser", "#0abfbc", 6)}${tile(1, 2, "Files", "#f26b78", 4)}
          <div slot="dock" style="background:#29221f;color:#fff;padding:6px;font-size:12px">Search or ask</div>
        </lc-tile-grid>
      `,
    },
  ],
};
