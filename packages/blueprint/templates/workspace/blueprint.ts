import { defineBlueprint, workspace } from "@lightstart/blueprint";

export default defineBlueprint({
  title: "My system",
  summary: "A small bookshop: customers browse the catalogue, place orders and get updates.",
  sources: [workspace(["packages/*"], { under: "packages" })],
  // site: { url: "https://example.com/bookshop" },
});
