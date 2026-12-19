/**
 * @file `light blueprint:inspect <id>`: print one node with its tree place and the links, flows,
 * machines, decisions and tours that name it; an unknown id exits 1 with close ids.
 */
import { defineCommand } from "@lightstart/cli";
import { inspectNode, loadBlueprint, projectRoot } from "../../../index.ts";

export default defineCommand({
  description: "Inspect one node of the project's blueprint",
  usage: "light blueprint:inspect <id>",
  args: {
    id: { positional: true, required: true, description: "Node id to inspect" },
  },
  async run(ctx, { id }) {
    const projectDir = projectRoot(ctx.projectDir);
    const loaded = await loadBlueprint(projectDir);
    if (!loaded.blueprint) {
      for (const finding of loaded.findings) {
        if (finding.severity === "error") ctx.log.error(`${finding.rule}: ${finding.message}`);
      }
      return 1;
    }
    const text = inspectNode(loaded.blueprint, id);
    if (text === null) {
      ctx.log.error(`no node "${id}"`);
      const needle = id.toLowerCase();
      const close = Object.keys(loaded.blueprint.nodes)
        .filter((nodeId) => nodeId.toLowerCase().includes(needle))
        .slice(0, 5);
      if (close.length > 0) ctx.log.log(`did you mean: ${close.join(", ")}`);
      return 1;
    }
    ctx.log.log(text);
    return 0;
  },
});
