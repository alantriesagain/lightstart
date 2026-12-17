// The plugin API's `hub` calls, answered for the runtime (runtime.ts dispatches by namespace):
// the hub the real app starts (src/hub/client.ts, src/hub/daemon.ts): the lightcodes running now,
// a message into one, and the tasks it keeps. A test, a selftest and --ephemeral name no hub root,
// so every call answers empty without contacting anything. The sender is this session's key
// (`<agent>-<id>` from the journal's meta), or "assistant" when this lightcode is the assistant:
// a plugin cannot name another.
import { PreludePart } from "@lightstart/plugins/prelude.ts";
import type { JsRuntime } from "../runtime/runtime.ts";
import { HostAnswer } from "@lightstart/plugins/engine.ts";
import type { TaskRecord } from "../conversation/journal-types.ts";
import { current } from "../current.ts";
import { HubClient } from "../hub/client.ts";
import type { HubStatus } from "../hub/client.ts";
import { parseJson } from "@lightstart/lib/json.ts";
import { AccessAnswer, DispatchAnswer, DispatchRequest, LiveLightcode, SendAnswer, SendRequest, TaskChange, WorkerAgent, WorkerInfo } from "../hub/protocol.ts";
import { str, json, listText, objectText } from "./values.ts";

const clients = new Map<string, HubClient>();

/** The hub client over `root`, one per root this process talks to; null when there is no hub root. */
const clientOf = (root: string): HubClient | null => {
  if (root.length === 0) return null;
  let c = clients.get(root);
  if (c === undefined) {
    c = new HubClient(root);
    clients.set(root, c);
  }
  return c;
};

/** Who a message or a task change comes from: the assistant, or this session's key. */
const senderOf = (rt: JsRuntime): string => (current.run.assistant ? "assistant" : rt.host.session.live().key());

const liveText = (l: LiveLightcode): string =>
  objectText(
    ["pid", "folder", "project", "agent", "harness", "session", "device", "key", "assistant", "state", "title"],
    [String(l.pid), json(l.folder), json(l.project), json(l.agent), json(l.harness), json(l.session), json(l.device), json(l.key()), String(l.assistant), json(l.state), json(l.title)],
  );

const taskText = (t: TaskRecord): string =>
  objectText(
    ["id", "rev", "project", "title", "state", "sessions", "by", "note", "due", "hasTime", "kind", "link", "source", "createdMs", "updatedMs"],
    [
      json(t.id),
      String(t.rev),
      json(t.project),
      json(t.title),
      json(t.state),
      json(t.sessions),
      json(t.by),
      json(t.note),
      String(t.due),
      String(t.hasTime),
      json(t.kind),
      json(t.link),
      json(t.source),
      String(t.createdMs),
      String(t.updatedMs),
    ],
  );

const workerAgentText = (a: WorkerAgent): string => objectText(["id", "version", "login"], [json(a.id), json(a.version), String(a.login)]);

const workerText = (w: WorkerInfo): string => {
  const agents: string[] = [];
  for (const a of w.agents) agents.push(workerAgentText(a));
  return objectText(
    ["id", "name", "kind", "online", "stale", "lastSeenMs", "os", "arch", "cpus", "memoryMb", "load", "agents", "providers", "box", "hubSessions"],
    [
      json(w.id),
      json(w.name),
      json(w.kind),
      String(w.online),
      String(w.stale),
      String(w.lastSeenMs),
      json(w.os),
      json(w.arch),
      String(w.cpus),
      String(w.memoryMb),
      json(w.load),
      listText(agents),
      json(w.providers),
      String(w.box),
      String(w.hubSessions),
    ],
  );
};

const sendText = (s: SendAnswer): string => objectText(["delivered", "queued", "why"], [String(s.delivered), String(s.queued), json(s.why)]);

const accessText = (ok: boolean, why: string): string => objectText(["ok", "why"], [String(ok), json(why)]);

const dispatchText = (a: DispatchAnswer): string => objectText(["ok", "pid", "why"], [String(a.ok), String(a.pid), json(a.why)]);

const dispatchWhy = (why: string): string => {
  const a = new DispatchAnswer();
  a.why = why;
  return dispatchText(a);
};

/** Plugin call `name` with its arguments `a`, answered; null for a call of another namespace. */
export const answerHub = (rt: JsRuntime, name: string, a: unknown[]): HostAnswer | null => {
  const root = current.run.hubRoot;
  const client = clientOf(root);
  switch (name) {
    case "hub.ensure": {
      const owner = str(a[0]);
      const fn = Number(a[2]);
      if (client === null) return rt.settled(owner, fn, Promise.resolve(json(false)));
      const executable = current.run.real && a[1] === true ? process.execPath : "";
      return rt.settled(owner, fn, client.ensure(executable).then((ok: boolean) => json(ok)));
    }
    case "hub.live": {
      const owner = str(a[0]);
      const fn = Number(a[1]);
      if (client === null) return rt.settled(owner, fn, Promise.resolve("[]"));
      return rt.settled(
        owner,
        fn,
        client.state().then((s: HubStatus) => {
          const out: string[] = [];
          for (const l of s.lightcodes) out.push(liveText(l));
          return listText(out);
        }),
      );
    }
    case "hub.workers": {
      const owner = str(a[0]);
      const fn = Number(a[1]);
      if (client === null) return rt.settled(owner, fn, Promise.resolve("[]"));
      return rt.settled(
        owner,
        fn,
        client.workers().then((ws: WorkerInfo[]) => {
          const out: string[] = [];
          for (const w of ws) out.push(workerText(w));
          return listText(out);
        }),
      );
    }
    case "hub.send": {
      const owner = str(a[0]);
      const fn = Number(a[3]);
      const target = str(a[1]);
      const text = str(a[2]);
      if (client === null) return rt.settled(owner, fn, Promise.resolve(objectText(["delivered", "queued", "why"], ["false", "false", json("no hub")])));
      const req = new SendRequest();
      req.target = target;
      req.text = text;
      req.from = senderOf(rt);
      return rt.settled(
        owner,
        fn,
        client.send(req).then((s: SendAnswer) => sendText(s)),
      );
    }
    case "hub.answerAccess": {
      const owner = str(a[0]);
      const fn = Number(a[5]);
      const target = str(a[1]);
      const path = str(a[2]);
      const grant = a[3] === true;
      const reason = str(a[4]);
      if (!current.run.assistant) return rt.settled(owner, fn, Promise.resolve(accessText(false, "only the assistant answers access requests")));
      if (client === null) return rt.settled(owner, fn, Promise.resolve(accessText(false, "no hub")));
      const answer = new AccessAnswer();
      answer.target = target;
      answer.path = path;
      answer.grant = grant;
      answer.reason = reason;
      answer.from = "assistant";
      return rt.settled(
        owner,
        fn,
        client.answerAccess(answer).then((r: { ok: boolean; why: string }) => accessText(r.ok, r.why)),
      );
    }
    case "hub.dispatch": {
      const owner = str(a[0]);
      const fn = Number(a[8]);
      if (client === null) return rt.settled(owner, fn, Promise.resolve(dispatchWhy("no hub")));
      const req = new DispatchRequest();
      req.folder = str(a[1]);
      req.prompt = str(a[2]);
      req.agent = str(a[3]);
      req.resume = str(a[4]);
      req.task = str(a[5]);
      req.worker = str(a[6]);
      req.harness = str(a[7]);
      return rt.settled(
        owner,
        fn,
        (async (): Promise<string> => {
          if (!(await client.probe())) return dispatchWhy("no hub");
          const answer = await client.request("POST", "/api/dispatch", req.toJson());
          if (!answer.ok) return dispatchWhy(answer.status === 0 ? answer.text : "status " + String(answer.status));
          return dispatchText(DispatchAnswer.of(parseJson(answer.text)));
        })(),
      );
    }
    case "hub.addTask": {
      const owner = str(a[0]);
      const fn = Number(a[2]);
      if (client === null) return rt.settled(owner, fn, Promise.resolve("null"));
      const change = TaskChange.of(a[1]);
      change.by = senderOf(rt);
      const executable = current.run.real ? process.execPath : "";
      return rt.settled(
        owner,
        fn,
        client.taskOnDemand(change, true, executable).then((t: TaskRecord | null) => (t !== null ? taskText(t) : "null")),
      );
    }
    case "hub.updateTask": {
      const owner = str(a[0]);
      const fn = Number(a[2]);
      if (client === null) return rt.settled(owner, fn, Promise.resolve("null"));
      const change = TaskChange.of(a[1]);
      change.by = senderOf(rt);
      const executable = current.run.real ? process.execPath : "";
      return rt.settled(
        owner,
        fn,
        client.taskOnDemand(change, false, executable).then((t: TaskRecord | null) => (t !== null ? taskText(t) : "null")),
      );
    }
    default:
      return null;
  }
};

/** The `hub` namespace of the plugin API, its JS side: the calls these answers take. */
export const NAMESPACE_HUB = new PreludePart("hub", `        ensure: (start) => later("hub.ensure", id, start === true),
        live: () => later("hub.live", id),
        workers: () => later("hub.workers", id),
        send: (target, text) => later("hub.send", id, String(target), String(text)),
        answerAccess: (target, path, grant, reason) => later("hub.answerAccess", id, String(target), String(path), grant === true, String(reason)),
        dispatch: (folder, prompt, agent, resume, task, worker, harness) => later("hub.dispatch", id, String(folder), String(prompt), String(agent ?? ""), String(resume ?? ""), String(task ?? ""), String(worker ?? ""), String(harness ?? "")),
        addTask: (task) => later("hub.addTask", id, task),
        updateTask: (task) => later("hub.updateTask", id, task),
`);
