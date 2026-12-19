import { part } from "@lightstart/blueprint";

export default part({
  tours: {
    bookshop: {
      title: "Tour the bookshop",
      summary: "From the whole system to one order.",
      steps: [
        {
          title: "The bookshop at a glance",
          text: "Customers order books from the bookshop, which talks to a payment provider.",
        },
        {
          title: "Inside the bookshop",
          text: "The storefront, orders service and catalogue database hold the shop's work.",
          focus: "bookshop",
        },
        {
          title: "Where orders run",
          text: "Orders checks stock, charges the card and hands updates to notifications.",
          focus: "orders",
        },
        {
          title: "Notification delivery",
          text: "An update is queued, sent, or retried after a failure.",
          machine: "deliverNotification",
        },
        {
          title: "Placing an order",
          text: "Follow one order from the basket to the confirmation email, branching on stock.",
          flow: "placeOrder",
        },
      ],
    },
  },
});
