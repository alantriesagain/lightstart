import { html } from "@lightstart/light/html";

const LEVELS = [4, 12, 30, 44, 62, 58, 41, 20, 8, 6, 18, 36, 70, 79, 66, 40, 22, 30, 48, 52, 34, 16, 9, 5];

export default {
  description: "A voice message or a short recording: play and pause, its shape to move through, its length and speed.",
  previewWidth: 280,
  preview: () => html`<lc-audio label="Voice message" duration="12" .levels=${LEVELS}></lc-audio>`,
  examples: [
    {
      title: "In a conversation",
      description: "It takes the bubble's colours.",
      render: () => html`
        <lc-message position="single" author="Ana" time="20:12"><lc-audio label="Voice message from Ana" duration="12" .levels=${LEVELS}></lc-audio></lc-message>
        <lc-message position="single" mine state="read" time="20:14"><lc-audio label="Your voice message" duration="75" .levels=${LEVELS}></lc-audio></lc-message>
      `,
    },
    {
      title: "Fetching, and not to be had",
      render: () => html`
        <lc-audio label="Voice message" duration="8" state="loading" .levels=${LEVELS}></lc-audio>
        <lc-audio label="Voice message" duration="8" state="failed" .levels=${LEVELS}></lc-audio>
      `,
    },
  ],
};
