import { defineApp } from "@lightstart/app";

export default defineApp({ name: "admin", title: "Admin", host: "web", base: "/admin", layout: "admin-shell", scheme: "system" });
