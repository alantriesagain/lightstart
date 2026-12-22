import { html } from "@lightstart/light/html";

export default {
  description: "Where a message is written: a growing textarea, a Send button, and slots for attach, microphone and a quoted reply.",
  previewWidth: 360,
  preview: () => html`
    <lc-composer placeholder="Type a message"></lc-composer>
  `,
  examples: [
    {
      title: "Basic",
      render: () => html`
        <lc-composer label="Message" placeholder="Type a message"></lc-composer>
      `,
    },
    {
      title: "With a quoted reply and an attach button",
      render: () => html`
        <lc-composer label="Message Ana" value="See you at eight!">
          <span slot="above">Replying to Ana: "Are we still on tonight?"</span>
          <lc-button slot="start" type="button" ghost aria-label="Attach a file">+</lc-button>
        </lc-composer>
      `,
    },
    {
      title: "A microphone while empty",
      render: () => html`
        <lc-composer label="Message" placeholder="Type a message">
          <lc-button slot="end" type="button" ghost aria-label="Record a voice message">●</lc-button>
        </lc-composer>
      `,
    },
    {
      title: "Disabled and busy",
      render: () => html`
        <lc-composer label="Disabled" placeholder="Disabled" disabled></lc-composer>
        <lc-composer label="Sending" value="Sending this now" busy></lc-composer>
      `,
    },
  ],
};
