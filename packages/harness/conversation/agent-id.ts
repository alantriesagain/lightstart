// The id lightcode's own agent had before it became the light agent: old configs, records and
// requests still name it, and every id read from outside the program goes through here.
export const agentId = (id: string): string => {
  if (id === "harness") return "light-agent";
  if (id.startsWith("harness@")) return "light-agent@" + id.slice("harness@".length);
  if (id.startsWith("harness:")) return "light-agent:" + id.slice("harness:".length);
  return id;
};
