// The kit's row classes for the session and skill records: lightcode's generated rows (its models)
// carry the same fields and are these shapes, without the kit depending on the app's generated
// folder.
export class SessionsRow {
  id = "";
  title = "";
  titleBy = "";
  createdMs = 0;
  updatedMs = 0;
  costUsd = 0;
  thinkingTokens = 0;
  model = "";
  effort = "";
  contextWindow = 0;
  baseCommit = "";
  file = "";
  agent = "";

  constructor(id: string, title: string, titleBy: string, createdMs: number, updatedMs: number, costUsd: number, thinkingTokens: number, model: string, effort: string, contextWindow: number, baseCommit: string, file: string, agent: string) {
    this.id = id;
    this.title = title;
    this.titleBy = titleBy;
    this.createdMs = createdMs;
    this.updatedMs = updatedMs;
    this.costUsd = costUsd;
    this.thinkingTokens = thinkingTokens;
    this.model = model;
    this.effort = effort;
    this.contextWindow = contextWindow;
    this.baseCommit = baseCommit;
    this.file = file;
    this.agent = agent;
  }
}

export class SkillsRow {
  id = "";
  session = "";
  agent = "";
  skill = "";
  typed = false;
  state = "";
  startedMs = 0;
  endedMs = 0;
  calls = 0;

  constructor(id: string, session: string, agent: string, skill: string, typed: boolean, state: string, startedMs: number, endedMs: number, calls: number) {
    this.id = id;
    this.session = session;
    this.agent = agent;
    this.skill = skill;
    this.typed = typed;
    this.state = state;
    this.startedMs = startedMs;
    this.endedMs = endedMs;
    this.calls = calls;
  }
}
