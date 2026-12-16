// The app's completer: one short answer from a provider the light agent already speaks to, for the work
// lightcode asks a model for itself (session titles and summaries). It builds the config, registry,
// auth and model client lazily, and again when config.json or auth.json changed, so a provider or a
// key added while the app runs works without a restart. A call never rejects: it settles the text,
// the provider's error, "timed out", or that no provider has a key.
import { Completer, Completion } from "../agent/completer.ts";
import { Auth } from "../light-agent/auth.ts";
import { LightAgentConfig } from "../light-agent/config.ts";
import { Abort } from "../light-agent/loop/abort.ts";
import { ModelClient, ModelRequest, StreamListener } from "../light-agent/model/client.ts";
import { CANCELLED, Message, textPart } from "../light-agent/model/message.ts";
import { ModelInfo, ModelRegistry } from "../light-agent/model/registry.ts";
import { LightAgentPaths } from "../light-agent/paths.ts";
import { CHEAP, CHEAP_ORDER } from "../light-agent/session/title.ts";
import { errorMessage } from "@lightstart/lib/json.ts";
import { stampOf } from "@lightstart/lib/fs.ts";
import { trail } from "@lightstart/lib/log.ts";

const TIMEOUT_MS = 30000;
const NO_KEY = "no model provider is usable: set a key with lightcode --light-agent-auth <provider> or add a provider with \"auth\": \"none\"";

/** A prepared registry, auth and client (a test): the production path over config.json is skipped. */
export class CompleterOptions {
  /** The most tokens an answer may take (400 covers a session summary; a title is far shorter). */
  maxTokens = 400;
  registry: ModelRegistry | null = null;
  auth: Auth | null = null;
  client: ModelClient | null = null;
}

export class ProviderCompleter extends Completer {
  private readonly configPath: string;
  private readonly authPath: string;
  private readonly maxTokens: number;
  private readonly prepared: CompleterOptions;
  private registry: ModelRegistry | null = null;
  private auth: Auth | null = null;
  private client: ModelClient | null = null;
  private stamp = "";

  constructor(storeRoot: string, configPath: string, options: CompleterOptions | null = null) {
    super();
    this.configPath = configPath;
    this.authPath = new LightAgentPaths(storeRoot).authPath();
    this.prepared = options !== null ? options : new CompleterOptions();
    this.maxTokens = this.prepared.maxTokens;
  }

  /** The model a call with `hint` goes to, or null when no provider has a key (the tests read the rule here, without a call). */
  resolveModel(hint: string): ModelInfo | null {
    this.ensure();
    const registry = this.registry;
    const auth = this.auth;
    return registry !== null && auth !== null ? this.choose(registry, auth, hint) : null;
  }

  complete(system: string, input: string, model: string): Promise<Completion> {
    return this.run(system, input, model);
  }

  private async run(system: string, input: string, model: string): Promise<Completion> {
    const done = new Completion();
    this.ensure();
    const registry = this.registry;
    const auth = this.auth;
    const client = this.client;
    if (registry === null || auth === null || client === null) {
      done.error = NO_KEY;
      return done;
    }
    const chosen = this.choose(registry, auth, model);
    if (chosen === null) {
      done.error = NO_KEY;
      return done;
    }
    const user = new Message("user", "c1");
    user.parts.push(textPart(input));
    const req = new ModelRequest(chosen.modelValue(), [system], [user]);
    // No thinking, or the model's least: these answers are a sentence or a title.
    req.effort = "off";
    req.maxTokens = this.maxTokens;
    let text = "";
    const listener = new StreamListener();
    listener.onText = (delta: string) => {
      text += delta;
    };
    const abort = new Abort();
    let timedOut = false;
    const timer = setTimeout(() => {
      // A timer's callback is a place work runs from: on the trail, so a crash here names it.
      const at = trail.within("completer", "timeout");
      timedOut = true;
      abort.fire();
      trail.leave(at);
    }, TIMEOUT_MS);
    try {
      const end = await client.stream(req, listener, abort);
      if (end.error.length > 0) done.error = end.error;
      else if (timedOut) done.error = "timed out";
      else if (end.stopReason === CANCELLED) done.error = "cancelled";
      else done.text = text;
      return done;
    } catch (err: unknown) {
      done.error = timedOut ? "timed out" : errorMessage(err, "the request failed");
      return done;
    } finally {
      clearTimeout(timer);
    }
  }

  /** The prepared trio when there is one, else the config, registry, auth and client built again when either file changed. */
  private ensure(): void {
    const prepared = this.prepared;
    if (prepared.registry !== null && prepared.auth !== null && prepared.client !== null) {
      this.registry = prepared.registry;
      this.auth = prepared.auth;
      this.client = prepared.client;
      return;
    }
    const stamp = stampOf(this.configPath) + "|" + stampOf(this.authPath);
    if (this.client !== null && stamp === this.stamp) return;
    const config = LightAgentConfig.read(this.configPath);
    const registry = ModelRegistry.builtIn();
    config.addProviders(registry);
    const auth = new Auth(this.authPath);
    this.registry = registry;
    this.auth = auth;
    this.client = new ModelClient(registry, auth, config.http, null);
    this.stamp = stamp;
  }

  /** `hint` when it names a model whose provider has a key, else the cheap models' order, else the first model of the first provider with a key. */
  private choose(registry: ModelRegistry, auth: Auth, hint: string): ModelInfo | null {
    const named = registry.model(hint);
    if (named !== null && this.keyed(registry, auth, named)) return named;
    for (const provider of CHEAP_ORDER) {
      const m = registry.model(CHEAP[provider] ?? "");
      if (m !== null && this.keyed(registry, auth, m)) return m;
    }
    for (const p of registry.providers) {
      if (!auth.usable(p)) continue;
      const m = registry.firstOf(p.id);
      if (m !== null) return m;
    }
    return null;
  }

  private keyed(registry: ModelRegistry, auth: Auth, m: ModelInfo): boolean {
    const p = registry.provider(m.provider);
    return p !== null && auth.usable(p);
  }
}
