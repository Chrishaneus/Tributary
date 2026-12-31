import type Anthropic from "@anthropic-ai/sdk";
import type { ToolCallRecord, AgentConfig } from "#lib/common/types.ts";
import type { NetworkPolicy } from "#lib/server/security/network-guard.ts";

export interface ToolContext {
  signal: AbortSignal;
  policy: NetworkPolicy;
  config: AgentConfig;
  chromiumPath?: string;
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

export interface AgentCallbacks {
  onText: (delta: string) => void;
  /** One line per tool call as it starts, for the run log. */
  onProgress: (line: string) => void;
  /** Each tool call once it's done, with its arguments and result. */
  onToolCall?: (call: ToolCallRecord) => void;
}
