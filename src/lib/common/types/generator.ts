import type { Workflow } from "#lib/common/types/workflow.ts";

export interface GenerateRequest {
  description: string;
  /** The provider and model to ask; empty for the defaults. */
  provider?: string;
  model?: string;
  /** To change a workflow instead of making one. */
  current?: Workflow;
  /** Answers to the model's earlier questions. */
  answers?: {
    question: string;
    answer: string;
  }[];
  /** Short instructions, for models with a small context: full details only for the kinds the description needs. */
  compact?: boolean;
}

/** What the generator is doing, as it happens: a status line, and the model's text as it arrives. */
export type GenerateEvent =
  | {
      type: "status";
      text: string;
    }
  | {
      type: "text";
      text: string;
    };

export interface ReviewNote {
  node: string;
  label: string;
  note: string;
}

export type GenerateResult =
  | {
      kind: "questions";
      questions: string[];
      meta: Record<string, unknown>;
    }
  | {
      kind: "workflow";
      workflow: Omit<Workflow, "id">;
      summary: string;
      review: ReviewNote[];
      /** Problems the model didn't fix; they show as the usual markers. */
      problems: string[];
      /** Secrets the workflow uses that aren't set. */
      missingSecrets: string[];
      /** How many times the model was asked. */
      attempts: number;
      meta: Record<string, unknown>;
    };
