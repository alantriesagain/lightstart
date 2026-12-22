import { html } from "@lightstart/light/html";

const PICTURE = `data:image/svg+xml,${encodeURIComponent("<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 600 400'><path fill='#7fb7d6' d='M0 0h600v250H0z'/><path fill='#e6cf9a' d='M0 250h600v150H0z'/><circle cx='460' cy='90' r='40' fill='#fff'/></svg>")}`;

/** @param {Event} event */
const open = (event) => {
  const viewer = /** @type {HTMLElement & { open: boolean }} */ (/** @type {HTMLElement} */ (event.currentTarget).nextElementSibling);
  viewer.open = true;
};
/** @param {Event} event */
const close = (event) => {
  /** @type {HTMLElement & { open: boolean }} */ (event.currentTarget).open = false;
};

export default {
  description: "One picture over the whole screen: pinch, double-tap or the wheel to zoom, pull down to close.",
  previewWidth: 280,
  preview: () => html`<lc-button @click=${open}>See the photo</lc-button><lc-image-viewer src=${PICTURE} label="A beach" @viewer-close=${close}></lc-image-viewer>`,
  examples: [
    {
      title: "While the picture is fetched",
      description: "The small copy first, with something turning.",
      render: () => html`<lc-button @click=${open}>Open</lc-button><lc-image-viewer preview=${PICTURE} state="loading" label="A beach" @viewer-close=${close}></lc-image-viewer>`,
    },
    {
      title: "Not to be had",
      render: () => html`<lc-button @click=${open}>Open</lc-button><lc-image-viewer preview=${PICTURE} state="failed" label="A beach" @viewer-close=${close}></lc-image-viewer>`,
    },
  ],
};
