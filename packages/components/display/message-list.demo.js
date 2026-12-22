import { html } from "@lightstart/light/html";

export default {
  description: "A scrolling column of messages that sticks to the end, keeps its place when older ones arrive, and offers a jump back.",
  previewWidth: 280,
  preview: () => html`
    <div style="height: 150px; display: flex;">
      <lc-message-list style="flex: 1;" loading>
        <lc-message position="single" text="Hi" time="20:12"></lc-message>
        <lc-message position="single" mine state="read" text="Hey!" time="20:14"></lc-message>
      </lc-message-list>
    </div>
  `,
  examples: [
    {
      title: "A conversation",
      render: () => html`
        <div style="height: 220px; display: flex;">
          <lc-message-list style="flex: 1;">
            <lc-message position="single" author="Ana" time="20:12" text="Are we still on for tonight?"></lc-message>
            <lc-message position="single" mine state="read" time="20:14" text="Yes! See you at 8."></lc-message>
          </lc-message-list>
        </div>
      `,
    },
    {
      title: "Loading older and unread",
      render: () => html`
        <div style="height: 180px; display: flex;">
          <lc-message-list style="flex: 1;" loading unread="3" threshold="24">
            <lc-message position="single" text="One" time="20:10"></lc-message>
            <lc-message position="single" text="Two" time="20:11"></lc-message>
            <lc-message position="single" text="Three" time="20:12"></lc-message>
          </lc-message-list>
        </div>
      `,
    },
  ],
};
