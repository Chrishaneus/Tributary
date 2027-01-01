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

export interface GeminiPart {
  text?: string;
  thought?: boolean;
  functionCall?: {
    id?: string;
    name: string;
    args?: Record<string, unknown>;
  };
  [key: string]: unknown;
}

/** One event of Gemini's streamed reply. */
export interface GeminiChunk {
  candidates?: {
    content?: { parts?: GeminiPart[] };
    finishReason?: string;
  }[];
  promptFeedback?: { blockReason?: string };
  usageMetadata?: {
    /** All of the prompt, its cached part included. */
    promptTokenCount?: number;
    cachedContentTokenCount?: number;
    candidatesTokenCount?: number;
    thoughtsTokenCount?: number;
  };
  modelVersion?: string;
  error?: { message?: string };
}

export interface GeminiModel {
  name: string;
  displayName?: string;
  outputTokenLimit?: number;
  supportedGenerationMethods?: string[];
  /** Whether it can think. */
  thinking?: boolean;
}

/** One item of a Responses API reply: a message, a function call, or reasoning (encrypted, to send back). */
export interface ResponsesOutputItem {
  type: string;
  call_id?: string;
  name?: string;
  arguments?: string;
  [key: string]: unknown;
}

/** A Responses API reply's state, as the events that end it give it. */
export interface ResponsesState {
  model?: string;
  incomplete_details?: { reason?: string } | null;
  error?: { message?: string } | null;
  usage?: {
    input_tokens?: number;
    input_tokens_details?: {
      cached_tokens?: number;
      cache_write_tokens?: number;
    };
    output_tokens?: number;
  } | null;
}

/** One event of a reply streamed by OpenAI's Responses API. */
export interface ResponsesStreamEvent {
  type?: string;
  delta?: string;
  summary_index?: number;
  item?: ResponsesOutputItem;
  response?: ResponsesState;
  message?: string;
}

/** One event of a streamed chat completion. */
export interface OpenAIChunk {
  model?: string;
  choices?: {
    delta?: {
      content?: string | null;
      tool_calls?: {
        index: number;
        id?: string;
        function?: {
          name?: string;
          arguments?: string;
        };
      }[];
    };
    finish_reason?: string | null;
  }[];
  usage?: {
    prompt_tokens?: number;
    completion_tokens?: number;
    prompt_tokens_details?: { cached_tokens?: number } | null;
  } | null;
  error?: { message?: string };
}

/** A tool call as it's streamed: its arguments come in pieces. */
export interface PartialToolCall {
  id: string;
  name: string;
  args: string;
}
