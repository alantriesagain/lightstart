import { part } from "@lightstart/blueprint";

export default part({
  flows: {
    placeOrder: {
      title: "Place an order",
      summary: "A customer orders a book that is in stock or is told when it is not.",
      steps: [
        {
          from: "customer",
          to: "storefront",
          text: "Adds a book to the basket",
          via: "HTTPS",
        },
        {
          from: "storefront",
          to: "orders",
          text: "Places the order",
          via: "rpc",
        },
        {
          frame: "alt",
          branches: [
            {
              label: "in stock",
              steps: [
                {
                  from: "orders",
                  to: "catalogue",
                  text: "Reserves a copy",
                  via: "SQL",
                },
                {
                  from: "orders",
                  to: "paymentProvider",
                  text: "Charges the card",
                  via: "HTTPS",
                },
                {
                  from: "paymentProvider",
                  to: "orders",
                  text: "Payment confirmed",
                  reply: true,
                },
              ],
            },
            {
              label: "out of stock",
              steps: [
                {
                  from: "orders",
                  to: "notifications",
                  text: "Schedules a restock notice",
                },
              ],
            },
          ],
        },
        {
          from: "notifications",
          to: "customer",
          text: "Sends the order update",
          via: "email",
        },
      ],
    },
  },
});
