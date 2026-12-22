import { html } from "@lightstart/light/html";

export default {
  description: "One chat in a list: avatar, name, last line, time, unread count and its muted, pinned and typing states.",
  previewWidth: 320,
  preview: () => html`
    <lc-conversation-row name="Ana Souza" seed="ana" last="See you at eight!" time="20:14" unread="2" pinned></lc-conversation-row>
  `,
  examples: [
    {
      title: "A list of chats",
      render: () => html`
        <div style="display: flex; flex-direction: column; width: 100%; max-width: 360px;">
          <lc-conversation-row name="Ana Souza" seed="ana" last="See you at eight!" time="20:14" unread="2" pinned active></lc-conversation-row>
          <lc-conversation-row name="Bruno Reis" seed="bruno" last="I found a place near the beach." time="19:40"></lc-conversation-row>
          <lc-conversation-row name="Carla Dias" seed="carla" last="Thanks!" time="Yesterday" muted></lc-conversation-row>
        </div>
      `,
    },
    {
      title: "Typing, muted and many unread",
      render: () => html`
        <div style="display: flex; flex-direction: column; width: 100%; max-width: 360px;">
          <lc-conversation-row name="Ana Souza" seed="ana" last="Ignored while typing" time="20:14" typing></lc-conversation-row>
          <lc-conversation-row name="Carla Dias" seed="carla" last="Thanks!" time="Yesterday" muted></lc-conversation-row>
          <lc-conversation-row name="Davi Souza" seed="davi" last="A hundred messages" time="Mon" unread="120" pinned></lc-conversation-row>
        </div>
      `,
    },
    {
      title: "Slots for a provider mark and a status",
      render: () => html`
        <div style="width: 100%; max-width: 360px;">
          <lc-conversation-row name="Ana on WhatsApp" seed="ana" last="Ahoy!" time="20:14">
            <lc-badge slot="mark" soft size="xs">WA</lc-badge>
            <lc-icon slot="status" name="check-check" size="14"></lc-icon>
          </lc-conversation-row>
        </div>
      `,
    },
  ],
};
