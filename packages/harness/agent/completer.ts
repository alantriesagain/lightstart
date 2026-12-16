// One short completion from a model, for the work lightcode asks a model for itself (session titles,
// summaries). src/agent sits below the light agent, so it names only this abstract class; the app
// subclasses it over the light agent's model providers and hands it to the Titler and the Summarizer.

/** What a completion answered: its text, or why there is none. */
export class Completion {
  text = "";
  /** Why there is no text ("" when the call answered). */
  error = "";
}

/** Asks a model once: `system` as the system prompt, `input` as the one user message. */
export abstract class Completer {
  /** The answer, never rejected: a failure, a timeout or no provider with a key settles with `error` set. `model` is a hint ("" for the completer's own choice). */
  abstract complete(system: string, input: string, model: string): Promise<Completion>;
}
