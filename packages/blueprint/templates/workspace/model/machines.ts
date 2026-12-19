import { part } from "@lightstart/blueprint";

export default part({
  machines: {
    deliverNotification: {
      title: "Notification delivery",
      summary: "How an order update moves from queued to sent or failed.",
      of: "notifications",
      initial: "queued",
      states: ["queued", "sending", { id: "sent", label: "Sent", final: true }, "failed"],
      transitions: [
        { from: "queued", to: "sending", on: "attempt" },
        { from: "sending", to: "sent", on: "delivered" },
        {
          from: "sending",
          to: "failed",
          on: "rejected",
          guard: "address invalid",
        },
        { from: "failed", to: "queued", on: "retry", action: "requeue" },
      ],
    },
  },
});
