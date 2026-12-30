// node-only
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { done, eq } from "@lightstart/test/assert.ts";

const root = fileURLToPath(new URL("..", import.meta.url));
const files = [".", "read", "try", "lean"].flatMap((folder) => readdirSync(join(root, folder)).filter((name) => name.endsWith(".ts")).map((name) => join(folder, name)));

const outside = files.flatMap((file) => [...readFileSync(join(root, file), "utf8").matchAll(/from "([^"]+)"/g)].map((match) => match[1] ?? "").filter((name) => !name.startsWith(".") && !name.startsWith("node:") && name !== "typescript"));
eq("outside the command, the tool needs only node and TypeScript", outside.join(" "), "");
eq("every module was looked at", files.length > 10 ? "yes" : files.join(" "), "yes");
done();
