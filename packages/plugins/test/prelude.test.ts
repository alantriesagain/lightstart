// ffi: native/ffi.json
/**
 * @file The prelude built for an app: its global holds plugin(), util and the theme; a plugin registers
 * through `call("plugin", …)` with its activate function's id; invoked, it calls the app's namespace,
 * which goes to the core as `__host` with its arguments as JSON; the core's answer comes back parsed.
 */
import { done, eq, eqn, ok } from "@lightstart/test/assert.ts";
import { FAILED, HostAnswer, HostHandler, JsEngine, OK } from "../engine.ts";
import { buildPrelude } from "../prelude.ts";

class Core extends HostHandler {
  activate = -1;
  seen: string[] = [];

  override answer(name: string, args: string): HostAnswer {
    this.seen.push(name + " " + args);
    if (name === "plugin") {
      this.activate = (JSON.parse(args) as unknown[])[3] as number;
      return new HostAnswer(OK, "null");
    }
    if (name === "greet") return new HostAnswer(OK, JSON.stringify("hi " + String((JSON.parse(args) as unknown[])[0])));
    return new HostAnswer(FAILED, "no " + name);
  }
}

const core = new Core();
const engine = new JsEngine(core, 16, 1000);
const prelude = buildPrelude("app", '{"dim":"gray","marks":{"M":"yellow"},"frames":["-","\\\\","|","/"],"tick":250}', "      greet: (who) => call(\"greet\", String(who)),\n");
const built = engine.eval(prelude, "app:prelude");
eq("the prelude evaluates", String(built.status), "0");
eq("the global holds the version, util and the theme", engine.eval("typeof app.plugin + \" \" + app.version + \" \" + typeof app.util.width + \" \" + app.theme.dim + \" \" + app.theme.spinner(250)", "global.js").text, "function 1 function gray \\");
const aliased = new JsEngine(new Core(), 16, 1000);
aliased.eval(buildPrelude("app", '{"dim":"gray","marks":{},"frames":["-"],"tick":250}', "", ["kit", "app"]), "aliased:prelude");
eq("an alias names the same global, the global's own name not twice", aliased.eval("String(kit === app) + \" \" + typeof kit.plugin", "alias.js").text, "true function");
eq("util measures text as the screen does", engine.eval("String(app.util.width(\"ab\u4e2d\"))", "width.js").text, "4");
eq("util.wrap keeps words", engine.eval('app.util.wrap("just now", 20).join("|")', "wrap.js").text, "just now");
eq("util.throttle runs once in its window", engine.eval('const f = app.util.throttle(() => { globalThis.n = (globalThis.n ?? 0) + 1; }, 1000); f(); f(); f(); String(globalThis.n)', "throttle.js").text, "1");
eq("util.str and util.num", engine.eval('app.util.str(1) + "|" + app.util.str("x") + "|" + app.util.num("x", 2)', "narrow.js").text, "|x|2");
eq("util.list, util.obj and util.parse", engine.eval('String(app.util.list(1).length) + "|" + String(app.util.obj([])) + "|" + String(app.util.parse("{nope"))', "json.js").text, "0|null|null");
eq("util.quote", engine.eval('app.util.quote("a" + String.fromCharCode(39) + "b")', "quote.js").text, "'a'\\''b'");
eq("util.meter draws segments by default", engine.eval('JSON.stringify(app.util.meter(0.3, 4, "red").map((r) => r.text + "/" + r.fg + "/" + String(r.bg)))', "meter.js").text, '["▰/red/undefined","▱▱▱/gray/undefined"]');
eq("util.meter draws eighths in the smooth style on the track", engine.eval('JSON.stringify(app.util.meter(0.3, 4, "red", { style: "smooth", track: "blue" }).map((r) => r.text + "/" + r.fg + "/" + r.bg))', "meter-smooth.js").text, '["█/red/blue","▎/red/blue","  //blue"]');
eq("util.meter takes an empty color for segments", engine.eval('app.util.meter(0.5, 4, "red", { empty: "cyan" }).map((r) => r.text + "/" + r.fg).join(" ")', "meter-empty.js").text, "▰▰/red ▱▱/cyan");
eq("util.meter clamps and needs a cell", engine.eval('app.util.meter(2, 3, "red").map((r) => r.text).join("") + "|" + String(app.util.meter(0.5, 0, "red").length)', "meter2.js").text, "▰▰▰|0");
eq("util.segmented marks the active segment", engine.eval('app.util.segmented(["All", "Changed"], 1).map((r) => r.text + (r.bold === true ? "*" : "")).join("")', "segmented.js").text, " All │ Changed *");
eq("util.segmentAt finds the segment under a cell, a separator none", engine.eval('[0, 4, 5, 6, 14, 15].map((x) => app.util.segmentAt(["All", "Changed"], x)).join(" ")', "segment-at.js").text, "0 0 -1 1 1 -1");
engine.eval("__file(\"one.js\"); app.plugin({ id: \"one\", requires: [\"two\"], activate(api) { globalThis.got = api.greet(\"x\"); } });", "one.js");
ok("the registration reached the core with the id, the requirements and the file", core.seen.some((s) => s.startsWith("plugin [\"one\",[\"two\"],true,")) && core.seen[0].includes("\"one.js\""));
eqn("the activate function got an id", core.activate >= 0 ? 1 : 0, 1);
const ran = engine.invoke(core.activate, "[]");
eq("invoked, it called the app's namespace, answered by the core", String(ran.status) + " " + engine.eval("got", "got.js").text, "0 hi x");
ok("the call crossed as JSON, with its registration", core.seen[core.seen.length - 1].startsWith('greet ["x",') && core.seen[core.seen.length - 1].includes('"@r'));
const bad = engine.eval("app.plugin({})", "bad.js");
ok("a plugin without an id is refused in the app's name", bad.status === FAILED && bad.message().includes("app.plugin: a plugin needs an id"));
engine.eval("__file(\"gate.js\"); app.plugin({ id: \"gate\", agent(agent) { globalThis.gotAgent = agent; } });", "gate.js");
ok("a plugin with only an agent part registers with no activate function", core.seen[core.seen.length - 1].startsWith("plugin [\"gate\",[],true,-1,-1,") && engine.eval("typeof globalThis.gotAgent", "gate.js").text === "undefined");
engine.eval("__retire(1)", "retire.js");
eqn("retired, its functions are gone", engine.invoke(core.activate, "[]").status, FAILED);
const naming = new JsEngine(new Core(), 16, 1000);
naming.eval(buildPrelude("app", '{"dim":"gray","marks":{},"frames":["-"],"tick":250}', "      ids: () => [named(\"a\", () => 1), named(\"b\", () => 2), named(\"a\", () => 3)],\n"), "naming:prelude");
naming.eval('app.plugin({ id: "n", activate(api) { globalThis.ids = api.ids(); } });', "n.js");
naming.eval("__invoke(0, \"[]\")", "activate.js");
eq("a function given again under its name takes the place of the one before", naming.eval("String(ids[0] === ids[2] && ids[0] !== ids[1]) + __invoke(ids[0], \"[]\")", "ids.js").text, "true3");
done();
