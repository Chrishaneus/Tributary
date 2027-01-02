import type { AgentConfig, Preset } from "#lib/common/types";

/** How a preset has its changes made and delivered. */
export interface Delivery {
  /** The node whose output is the JSON list of changes. */
  from: string;
  /** The first of the four rows its nodes take. */
  row: number;
  /** The first line of each pull request, which goes into JSON text as it is: no quotes. */
  origin: string;
  /** What the person is asked before anything is pushed. */
  question: string;
  /** What else the Agent should know about the changes. */
  about?: string;
}

/** A preset that looks through one repository for something to improve. */
export interface Improvement extends Pick<Preset, "id" | "name" | "description"> {
  /** What the Agent that looks through it gets, its task at least. */
  look: Partial<AgentConfig> & Pick<AgentConfig, "task">;
  /** How to turn what it found into changes. */
  plan: string;
  /** The start of each branch's name. */
  prefix: string;
  mostChanges: number;
  /** The first line of each pull request: no quotes. */
  origin: string;
}
