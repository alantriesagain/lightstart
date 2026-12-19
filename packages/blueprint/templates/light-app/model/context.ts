import { part } from "@lightstart/blueprint";

export default part({
  nodes: {
    customer: {
      kind: "person",
      name: "Customer",
      summary: "Browses the catalogue and places orders.",
    },
    bookshop: {
      kind: "system",
      name: "Bookshop",
      summary: "The shop's catalogue, orders and stock.",
    },
    app: {
      kind: "container",
      parent: "bookshop",
      name: "Bookshop app",
      tech: "Light web app",
      summary: "Pages customers browse and order from.",
      milestone: "m1",
    },
    orders: {
      kind: "container",
      parent: "bookshop",
      name: "Orders",
      tech: "TypeScript",
      summary: "Takes orders, checks stock and records payment.",
    },
    catalogue: {
      kind: "store",
      parent: "bookshop",
      name: "Catalogue database",
      tech: "SQLite",
      summary: "Books, prices and stock counts.",
    },
    paymentProvider: {
      kind: "external",
      name: "Payment provider",
      summary: "Charges cards and confirms payment.",
      tech: "HTTPS API",
    },
    notifications: {
      kind: "component",
      parent: "orders",
      name: "Notifications",
      tech: "TypeScript",
      summary: "Sends order updates by email.",
      status: "next",
      milestone: "m2",
    },
  },
  annotate: {
    "app.controllers": {
      summary: "Controllers that load the catalogue and place orders.",
    },
    "app.views": {
      summary: "Views that draw the catalogue, basket and order pages.",
    },
    // When the app has models, lightApp adds an `app.models` group; annotate it here too.
  },
  links: [
    {
      from: "customer",
      to: "app",
      label: "browses and orders",
      via: "HTTPS",
    },
    {
      from: "app",
      to: "orders",
      label: "places orders",
      kind: "calls",
      via: "rpc",
    },
    {
      from: "orders",
      to: "catalogue",
      label: "reads and reserves stock",
      kind: "reads",
      via: "SQL",
    },
    {
      from: "orders",
      to: "paymentProvider",
      label: "charges cards",
      kind: "calls",
      via: "HTTPS",
    },
  ],
});
