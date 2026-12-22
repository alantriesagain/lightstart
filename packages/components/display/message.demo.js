import { html } from "@lightstart/light/html";

export default {
  description: "One chat bubble: text or rich content, its quote, media and reactions, with time and delivery state.",
  previewWidth: 300,
  preview: () => html`
    <lc-message position="first" author="Ana" text="Are we still on for tonight?"></lc-message>
    <lc-message position="last" mine state="read" time="20:14" text="Yes! See you at 8."></lc-message>
  `,
  examples: [
    {
      title: "A run of messages",
      render: () => html`
        <lc-message position="first" author="Ana" time="20:12" text="Are we still on for tonight?"></lc-message>
        <lc-message position="middle" time="20:12" text="I found a place near the beach."></lc-message>
        <lc-message position="last" time="20:12" text="Eight o'clock?"></lc-message>
        <lc-message position="single" mine state="read" time="20:14" text="Yes! See you at 8."></lc-message>
      `,
    },
    {
      title: "Delivery states",
      description: "Shown only on your own messages: sending, sent with one check, delivered with two, read in the accent colour.",
      render: () => html`
        <lc-message mine state="sending" time="20:14" text="On my way"></lc-message>
        <lc-message mine state="sent" time="20:14" text="Sent"></lc-message>
        <lc-message mine state="delivered" time="20:14" text="Delivered"></lc-message>
        <lc-message mine state="read" time="20:14" text="Read"></lc-message>
      `,
    },
    {
      title: "Failed with Retry",
      render: () => html`
        <lc-message mine state="failed" time="20:14" text="This one did not leave."></lc-message>
      `,
    },
    {
      title: "Rich content and slots",
      description: "A quote, media, reactions, or your own markup in place of text.",
      render: () => html`
        <lc-message position="single" author="Bruno" authorColor="rgb(194, 65, 12)" time="20:15">
          <span slot="quote">Ana: Yes! See you at 8.</span>
          <img slot="media" src="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='240' height='120'%3E%3Crect width='240' height='120' fill='%23d2d5d0'/%3E%3C/svg%3E" alt="A place by the sea">
          <lc-badge slot="reactions" soft>👍 2</lc-badge>
          <strong>Can't wait.</strong>
        </lc-message>
      `,
    },
  ],
};
