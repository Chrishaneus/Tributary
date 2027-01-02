import type { Effort, ClaudeConfig } from "#lib/common/types";
import type { CanUseTool, Options } from "@anthropic-ai/claude-agent-sdk";
import type Anthropic from "@anthropic-ai/sdk";

export interface ClaudeCodeRun {
  prompt: string;
  system: string;
  model: string;
  effort: Effort;
  maxTokens: number;
  maxTurns: number;
  showThinking?: boolean;
  /** Claude answers with JSON matching this schema. */
  schema?: Record<string, unknown>;
  /** Claude Code's own tools to switch on, such as WebSearch. None by default. */
  builtinTools?: string[];
  mcpServers?: Options["mcpServers"];
  /** Decides each tool call; anything it doesn't allow is refused. */
  canUseTool?: CanUseTool;
  signal: AbortSignal;
  onText: (delta: string) => void;
  onThinking?: (delta: string) => void;
  onToolUse?: (name: string, input: Record<string, unknown>) => void;
  /** Return only what Claude wrote after its last tool call, without its notes between the calls. */
  lastReplyOnly?: boolean;
}

export interface ClaudeCodeResult {
  /** All the text Claude wrote, across turns (the JSON, when there's a schema). */
  text: string;
  meta: Record<string, unknown>;
}

export interface ClaudeResult {
  text: string;
  meta: Record<string, unknown>;
}

/** Settings shared by every Claude request this app makes. */
export interface RequestSettings {
  model: string;
  maxTokens: number;
  effort: Effort;
  system: string;
  showThinking: boolean;
}

/** "api": the Anthropic SDK with an API key or `ant` profile. "claude-login": Claude Code's login on this machine. */
export type SignIn = "api" | "claude-login";

/** Tokens a step used, added up over all its requests. */
export interface TokenUsage {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
}

/** One Claude step: the node's settings with its prompts filled in, and where its text goes. */
export interface ClaudeStep {
  config: ClaudeConfig;
  prompt: string;
  system: string;
  /** For JSON output. */
  schema: Record<string, unknown> | undefined;
  onText: (delta: string) => void;
  onThinking: (delta: string) => void;
  signal: AbortSignal;
}

/** What Claude answered: the last message, and the content and usage of every turn it took. */
export interface ClaudeAnswer {
  message: Anthropic.Beta.BetaMessage;
  blocks: Anthropic.Beta.BetaContentBlock[];
  usage: TokenUsage;
  webSearches: number;
  webFetches: number;
}
