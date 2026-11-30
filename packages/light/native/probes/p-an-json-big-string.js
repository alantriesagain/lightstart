/**
 * @file Probe AN: a plugin process's output batch as JSON, at 1, 3, 5 and 8 MiB. One large string
 * survives; a batch of many lines, what `PluginProcess.flush` hands over as `"[" + JSON.stringify
 * (lines) + "]"`, crashes natively at 5 MiB: the builder grows a run whose move spans two mappings,
 * and the copy writes to a page the failed move already unmapped (README: SIGSEGV).
 */
for (const mib of [1, 3, 5, 8]) {
  console.log("size " + String(mib));
  const one = JSON.stringify(["x".repeat(mib * 1024 * 1024)]);
  console.log("one length " + String(one.length));
  const lines = [];
  const each = 2400;
  const count = Math.floor((mib * 1024 * 1024) / each);
  for (let i = 0; i < count; i++) lines.push("x".repeat(each));
  const batch = "[" + JSON.stringify(lines) + "]";
  console.log("batch length " + String(batch.length));
}
