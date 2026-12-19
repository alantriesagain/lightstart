import { part } from "@lightstart/blueprint";

export default part({
  milestones: {
    m1: {
      title: "Catalogue and orders online",
      order: 1,
      status: "done",
      summary: "Customers can browse and order books in stock.",
    },
    m2: {
      title: "Order updates by email",
      order: 2,
      status: "next",
      summary: "Customers receive an email when an order is placed or restocked.",
    },
  },
});
