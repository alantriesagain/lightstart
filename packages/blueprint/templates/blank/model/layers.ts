import { part } from "@lightstart/blueprint";

export default part({
  layers: {
    domain: {
      title: "Domain",
      order: 0,
      summary: "What the shop is about: the bookshop itself and its rules.",
    },
    application: {
      title: "Application",
      order: 1,
      summary: "Containers that run the shop's use cases.",
    },
    adapters: {
      title: "Adapters",
      order: 2,
      summary: "Ways in from people and ways out to other systems.",
    },
    infrastructure: {
      title: "Infrastructure",
      order: 3,
      summary: "Databases, payment and delivery services the shop relies on.",
    },
  },
  annotate: {
    bookshop: { layer: "domain" },
    orders: { layer: "application" },
    storefront: { layer: "adapters", side: "driving" },
    notifications: { layer: "adapters", side: "driven" },
    customer: { layer: "adapters", side: "driving" },
    catalogue: { layer: "infrastructure" },
    paymentProvider: { layer: "infrastructure", side: "driven" },
  },
});
