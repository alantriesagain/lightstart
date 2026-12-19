import { defineBlueprint, lightApp } from "@lightstart/blueprint";

export default defineBlueprint({
  title: "My system",
  summary: "A small bookshop app: customers browse the catalogue, place orders and get updates.",
  sources: [lightApp(".", { under: "app" })],
  // site: { url: "https://example.com/bookshop" },
});
