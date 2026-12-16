// The plugin API's `devices` calls, answered for the runtime (DEVICES.md): the devices lightcode
// knows, the calls that act on one (a shell line, copying files, copying the project with rsync) and
// the phones a scan finds. Each act runs here, outside the session's folder lock, so it asks the
// user first unless a grant covers it (the device trusted, a project grant in devices.json, or a
// session grant kept in memory); a scan only lists, so it does not ask.
import { PreludePart } from "@lightstart/plugins/prelude.ts";
import type { JsRuntime } from "../runtime/runtime.ts";
import { HostAnswer } from "@lightstart/plugins/engine.ts";
import { Ask } from "../conversation/requests.ts";
import { DEVICE_PULL, DEVICE_PUSH, DEVICE_RUN, DEVICE_SYNC } from "../conversation/journal-types.ts";
import { DeviceForward, DeviceInfo, DeviceResult, Devices } from "../services/devices.ts";
import { Store } from "../services/store.ts";
import { parseJson, recordOf, listOf } from "@lightstart/lib/json.ts";
import { str, num, json, listText, objectText } from "./values.ts";

const ONCE = "Allow once";
const SESSION = "Allow for this session";
const PROJECT = "Allow for this project";
const ALWAYS = "Always allow";
const DENY = "Deny";

const services = new Map<string, Devices>();

const serviceOf = (rt: JsRuntime): Devices => {
  const store = rt.host.session.store;
  const root = store !== null ? store.root : Store.defaultRoot();
  let d = services.get(root);
  if (d === undefined) {
    d = new Devices(root);
    services.set(root, d);
  }
  return d;
};

const deviceText = (d: DeviceInfo): string =>
  objectText(
    ["id", "name", "kind", "address", "host", "via", "port", "role", "online", "model", "os", "state", "lastSeenMs", "trusted"],
    [json(d.id), json(d.name), json(d.kind), json(d.address), json(d.host), json(d.via), String(d.port), json(d.role), String(d.online), json(d.model), json(d.os), json(d.state), String(d.lastSeenMs), String(d.trusted)],
  );

const resultText = (r: DeviceResult): string =>
  objectText(["ok", "code", "out", "err", "why"], [String(r.ok), String(r.code), json(r.out), json(r.err), json(r.why)]);

/** The grant the user chose in `reply`, with "deny" for a denial or a withdrawn request. */
const choiceOf = (reply: string): string => {
  const r = recordOf(parseJson(reply));
  if (r === null || str(r["state"]) !== "answered") return "deny";
  const answers = listOf(r["answers"]);
  if (answers.length === 0) return "deny";
  const a = recordOf(answers[0]);
  if (a === null) return "deny";
  const labels = a["labels"];
  if (!Array.isArray(labels)) return "deny";
  for (const l of labels as unknown[]) {
    if (l === ALWAYS) return "always";
    if (l === PROJECT) return "project";
    if (l === SESSION) return "session";
    if (l === ONCE) return "once";
    if (l === DENY) return "deny";
  }
  return "deny";
};

/** Ask the user whether `act` may run on `device`; the permission chosen. */
const askFor = (rt: JsRuntime, name: string, device: DeviceInfo, act: string, detail: string): Promise<string> => {
  const request: unknown = {
    category: "device",
    name: name,
    input: { device: device.id, act: act, detail: detail },
    questions: [
      {
        question: "Allow " + act + " on " + device.name + "? " + detail,
        header: "Device",
        options: [
          { label: ONCE, description: "This call only." },
          { label: SESSION, description: "Every call on this device for this session." },
          { label: PROJECT, description: "Every call on this device for this project." },
          { label: ALWAYS, description: "Every call on this device; it becomes trusted." },
          { label: DENY, description: "Do not run it." },
        ],
      },
    ],
  };
  const text = new Promise<string>((resolve) => {
    const ask = new Ask();
    ask.onReplied = (reply: string) => resolve(reply);
    rt.host.conversation.ask(ask, request);
  });
  return text.then(choiceOf);
};

/** Run `fn` on `device` when the user allows it; otherwise the denial. */
const allowed = async (rt: JsRuntime, name: string, deviceId: string, act: string, detail: string): Promise<{ svc: Devices; device: DeviceInfo; how: string } | string> => {
  const svc = serviceOf(rt);
  const device = svc.find(deviceId);
  if (device === null) return "unknown device: " + deviceId;
  const journal = rt.host.conversation.journal;
  const project = journal !== null ? journal.meta.project : "";
  let how = svc.grantFor(device.id, project);
  if (how.length === 0) how = await askFor(rt, name, device, act, detail);
  if (how === "deny") return "denied";
  if (how === "session") svc.allowForSession(device.id);
  if (how === "project") svc.grant(device.id, "project", project);
  if (how === "always") svc.grant(device.id, "always", "");
  return { svc: svc, device: device, how: how };
};

const denied = (): DeviceResult => {
  const r = new DeviceResult();
  r.why = "the user denied it";
  return r;
};

/** Plugin call `name` with its arguments `a`, answered; null for a call of another namespace. */
export const answerDevices = (rt: JsRuntime, name: string, a: unknown[]): HostAnswer | null => {
  switch (name) {
    case "devices.list": {
      return rt.settled(str(a[0]), num(a[1]), serviceOf(rt).list().then((devices: DeviceInfo[]) => {
        const out: string[] = [];
        for (const d of devices) out.push(deviceText(d));
        return listText(out);
      }));
    }
    case "devices.run": {
      const deviceId = str(a[1]);
      const command = str(a[2]);
      const cwd = str(a[3]);
      const wanted = num(a[4]);
      const timeoutMs = wanted > 0 ? wanted : 60000;
      return rt.settled(str(a[0]), num(a[5]), (async (): Promise<string> => {
        const pass = await allowed(rt, "DeviceRun", deviceId, "run " + JSON.stringify(command), command);
        if (typeof pass === "string") return resultText(denied());
        const started = Date.now();
        const r = await pass.svc.runOn(pass.device, command, cwd, timeoutMs > 0 ? timeoutMs : 60000);
        const journal = rt.host.conversation.journal;
        if (journal !== null) journal.device(DEVICE_RUN, { device: pass.device.id, command: command, code: r.code, ms: Date.now() - started, allowed: pass.how });
        return resultText(r);
      })());
    }
    case "devices.push":
    case "devices.pull": {
      const push = name === "devices.push";
      const deviceId = str(a[1]);
      const from = str(a[2]);
      const to = str(a[3]);
      return rt.settled(str(a[0]), num(a[4]), (async (): Promise<string> => {
        const act = (push ? "push " : "pull ") + from + " " + to;
        const pass = await allowed(rt, push ? "DevicePush" : "DevicePull", deviceId, act, from + " " + to);
        if (typeof pass === "string") return resultText(denied());
        const started = Date.now();
        const r = await pass.svc.copy(pass.device, push, from, to);
        const journal = rt.host.conversation.journal;
        if (journal !== null) journal.device(push ? DEVICE_PUSH : DEVICE_PULL, { device: pass.device.id, from: from, to: to, code: r.code, ms: Date.now() - started, allowed: pass.how });
        return resultText(r);
      })());
    }
    case "devices.scan": {
      const deviceId = str(a[1]);
      return rt.settled(str(a[0]), num(a[2]), (async (): Promise<string> => {
        const svc = serviceOf(rt);
        const device = svc.find(deviceId);
        const out: string[] = [];
        if (device !== null) {
          for (const d of await svc.scan(device)) out.push(deviceText(d));
        }
        return listText(out);
      })());
    }
    case "devices.forward": {
      const deviceId = str(a[1]);
      const remote = num(a[2]);
      const local = num(a[3]);
      return rt.settled(str(a[0]), num(a[4]), (async (): Promise<string> => {
        const pass = await allowed(rt, "DeviceForward", deviceId, "forward port " + String(remote) + " from " + deviceId, "127.0.0.1:" + String(remote));
        if (typeof pass === "string") throw new Error(pass === "denied" ? "the user denied it" : pass);
        const f = await pass.svc.forward(pass.device, remote, local > 0 ? local : 0);
        return json(f.local);
      })());
    }
    case "devices.unforward": {
      const deviceId = str(a[1]);
      const remote = num(a[2]);
      return rt.settled(str(a[0]), num(a[3]), (async (): Promise<string> => {
        const svc = serviceOf(rt);
        const device = svc.find(deviceId);
        if (device === null) throw new Error("unknown device: " + deviceId);
        const closed = await svc.unforward(device, remote);
        return closed ? "true" : "false";
      })());
    }
    case "devices.forwards": {
      return rt.settled(str(a[0]), num(a[1]), (async (): Promise<string> => {
        const out: string[] = [];
        for (const f of serviceOf(rt).forwards()) out.push(forwardText(f));
        return listText(out);
      })());
    }
    case "devices.sync": {
      const deviceId = str(a[1]);
      return rt.settled(str(a[0]), num(a[2]), (async (): Promise<string> => {
        const pass = await allowed(rt, "DeviceSync", deviceId, "sync the project to " + deviceId, "the session's project");
        if (typeof pass === "string") return resultText(denied());
        const journal = rt.host.conversation.journal;
        const folder = journal !== null ? journal.meta.folder : "";
        const started = Date.now();
        const r = await pass.svc.syncTo(pass.device, folder);
        if (journal !== null) journal.device(DEVICE_SYNC, { device: pass.device.id, folder: r.out, code: r.code, ms: Date.now() - started, allowed: pass.how });
        return resultText(r);
      })());
    }
  }
  return null;
};

const forwardText = (f: DeviceForward): string =>
  objectText(["device", "remote", "local", "since"], [json(f.device), String(f.remote), String(f.local), String(f.since)]);

/** The `devices` namespace of the plugin API, its JS side: the calls these answers take. */
export const NAMESPACE_DEVICES = new PreludePart("devices", `        list: () => later("devices.list", id),
        run: (device, command, cwd, timeoutMs) => later("devices.run", id, String(device), String(command), String(cwd ?? ""), Number(timeoutMs ?? 60000)),
        push: (device, from, to) => later("devices.push", id, String(device), String(from), String(to)),
        pull: (device, from, to) => later("devices.pull", id, String(device), String(from), String(to)),
        scan: (device) => later("devices.scan", id, String(device)),
        sync: (device) => later("devices.sync", id, String(device)),
        forward: (device, remotePort, localPort) => later("devices.forward", id, String(device), Number(remotePort), Number(localPort ?? 0)),
        unforward: (device, remotePort) => later("devices.unforward", id, String(device), Number(remotePort)),
        forwards: () => later("devices.forwards", id),
`);
