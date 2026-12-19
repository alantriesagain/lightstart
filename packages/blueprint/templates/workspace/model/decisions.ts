import { part } from "@lightstart/blueprint";

export default part({
  decisions: {
    singleDatabase: {
      title: "Keep catalogue and orders in one SQLite file",
      context: "An order reserves stock and records payment in the same step.",
      choice: "Store the catalogue, stock and orders in one SQLite database.",
      consequences: "Backup stays one file; a second writer needs a server database.",
      affects: ["catalogue", "orders"],
    },
    emailUpdates: {
      title: "Send order updates from a separate component",
      context: "Email delivery can fail or be slow without failing the order.",
      choice: "Queue order updates in the Notifications component.",
      consequences: "Orders finish before email is sent; failed sends retry.",
      affects: ["notifications", "orders"],
    },
  },
});
