import type { ToolCallRecord, AgentConfig } from "#lib/common/types";
import type { Workspace } from "#lib/server/repositories/types.ts";
import type { NetworkPolicy } from "#lib/server/security";
import type Anthropic from "@anthropic-ai/sdk";

export interface ToolContext {
  signal: AbortSignal;
  policy: NetworkPolicy;
  config: AgentConfig;
  chromiumPath?: string;
  /** One line for the run log, from a tool that takes a while. */
  onProgress?: (line: string) => void;
  /**
   * Waits for a person to approve or reject a step (as an Ask a person node does). Without it, steps
   * that need approval fail.
   */
  askApproval?: (message: string) => Promise<{
    approved: boolean;
    note: string;
  }>;
}

/** One tool the agent can call: its definition for Claude, an input check, and the code that runs it. */
export interface AgentTool {
  definition: Anthropic.Beta.BetaTool;
  /** Returns the checked input, or a sentence saying what's wrong with it. */
  check: (input: unknown) =>
    | {
        ok: true;
        value: Record<string, unknown>;
      }
    | {
        ok: false;
        error: string;
      };
  run: (input: Record<string, unknown>, context: ToolContext) => Promise<string>;
}

/** What the repository tools work with: a worktree, and how to cut long results. */
export interface Workbench {
  workspace: Workspace;
  clip: (text: string) => string;
}

/** A tool for a worktree. All its input is text. */
export interface RepositoryTool {
  name: string;
  description: string;
  properties: Record<
    string,
    {
      type: string;
      description: string;
    }
  >;
  /** The properties that may be left out. */
  optional?: string[];
  run: (input: Record<string, string>, context: ToolContext) => Promise<string>;
}

export interface AgentCallbacks {
  onText: (delta: string) => void;
  /** One line per tool call as it starts, for the run log. */
  onProgress: (line: string) => void;
  /** Each tool call once it's done, with its arguments and result. */
  onToolCall?: (call: ToolCallRecord) => void;
}

/** One Agent node's run, and the tool calls it has made. */
export interface AgentRun {
  config: AgentConfig;
  task: string;
  system: string;
  tools: AgentTool[];
  toolContext: ToolContext;
  callbacks: AgentCallbacks;
  toolCalls: ToolCallRecord[];
}

export type GitReadProvider = "github" | "gitlab" | "phabricator";
