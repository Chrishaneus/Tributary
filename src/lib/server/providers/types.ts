import type Anthropic from "@anthropic-ai/sdk";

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
  /** `raw` is the provider's own form of the message, sent back as it came (Gemini needs its signatures). */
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
}

export interface ChatReply {
  text: string;
  toolCalls: ChatToolCall[];
  stop: "end_turn" | "max_tokens" | "tool_use" | "refusal";
  usage: {
    input: number;
    output: number;
  };
  model: string;
  /** The reply as the provider's own message, to send back in later turns. */
  raw?: unknown;
}

/** What this app calls on a client: the beta Messages API. */
export interface ClaudeClient {
  beta: { messages: Pick<Anthropic.Beta.Messages, "stream" | "create"> };
}
