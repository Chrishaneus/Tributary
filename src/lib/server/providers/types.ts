import type Anthropic from "@anthropic-ai/sdk";
import type { ProviderConfig } from "#lib/common/providers";
import type { Effort } from "#lib/common/types";
import type { TokenUsage } from "#lib/server/claude/types.ts";

export interface ChatToolCall {
  id: string;
  name: string;
  input: Record<string, unknown>;
}

export type ChatMessage =
  | {
      role: "user";
      text: string;
    }
  /** `raw` is the provider's own form of the message, sent back as it came (Gemini needs its signatures, OpenAI its reasoning). */
  | {
      role: "assistant";
      text: string;
      toolCalls: ChatToolCall[];
      raw?: unknown;
    }
  | {
      role: "tool";
      results: {
        id: string;
        name: string;
        content: string;
        isError: boolean;
      }[];
    };

export interface ChatTool {
  name: string;
  description: string;
  schema: Record<string, unknown>;
}

export interface ChatRequest {
  model: string;
  system: string;
  maxTokens: number;
  /** A JSON Schema the reply must match. */
  schema?: Record<string, unknown>;
  messages: ChatMessage[];
  tools?: ChatTool[];
  /** Offer the tools but don't let the model call them (the agent's last turn). */
  noToolCalls?: boolean;
  /** How much the model thinks; `runChatModel` lowers it to what the model takes, or leaves it out. */
  effort?: Effort;
  /** Ask for a summary of the model's thinking. */
  showThinking?: boolean;
}

/** A request on its way to a provider, and where its text and thinking go as they arrive. */
export interface ChatRun {
  provider: ProviderConfig;
  request: ChatRequest;
  onText: (delta: string) => void;
  onThinking?: (delta: string) => void;
  signal: AbortSignal;
}

export interface ChatReply {
  text: string;
  toolCalls: ChatToolCall[];
  stop: "end_turn" | "max_tokens" | "tool_use" | "refusal";
  /** Input read from or written to the provider's cache isn't in `input`. */
  usage: TokenUsage;
  /** What the request cost in US dollars, when the model's price is known. */
  cost?: number;
  model: string;
  /** The reply as the provider's own message, to send back in later turns. */
  raw?: unknown;
}

/** What this app calls on a client: the beta Messages API. */
export interface ClaudeClient {
  beta: { messages: Pick<Anthropic.Beta.Messages, "stream" | "create"> };
}
