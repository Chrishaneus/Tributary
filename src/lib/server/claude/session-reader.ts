// Reads what a Claude Code session sends, message by message, until it has the result.
import { CREDENTIALS_HINT } from "#lib/server/claude/errors.ts";
import type { ClaudeCodeResult, ClaudeCodeRun } from "#lib/server/claude/types.ts";
import { noUsage, usageMeta } from "#lib/server/claude/usage.ts";
import type {
  SDKAssistantMessage,
  SDKMessage,
  SDKPartialAssistantMessage,
  SDKResultMessage,
  SDKResultSuccess,
} from "@anthropic-ai/claude-agent-sdk";

/** What Claude Code says when its login is missing or expired. */
const SIGN_IN_PROBLEM =
  /not logged in|please run \/login|invalid api key|authentication_error|authentication_failed|oauth/i;

/** Claude Code couldn't sign in: no Claude login on this machine, or it expired. */
export function isSignInError(text: string): boolean {
  return SIGN_IN_PROBLEM.test(text);
}

export const NOT_SIGNED_IN = `Claude Code isn't signed in on this machine. ${CREDENTIALS_HINT}`;

export class SessionReader {
  readonly #run: ClaudeCodeRun;
  readonly #texts: string[] = [];
  readonly #usage = noUsage();
  #model: string;
  #assistantError: string | undefined;
  #turns = 0;
  #isCallingTool = false;

  constructor(run: ClaudeCodeRun) {
    this.#run = run;
    this.#model = run.model;
  }

  /** Takes in one message, and returns the result once the session has one. */
  read(message: SDKMessage): ClaudeCodeResult | undefined {
    if (message.type === "result") {
      return this.#finish(message);
    }

    if (message.type === "system" && message.subtype === "init") {
      this.#model = message.model;
    } else if (message.type === "stream_event" && message.parent_tool_use_id === null) {
      return this.#readEvent(message.event);
    } else if (message.type === "assistant" && message.parent_tool_use_id === null) {
      this.#readReply(message);
    }

    return undefined;
  }

  /** A piece of a reply as it's written. Returns a result only for an answer cut at its limit. */
  #readEvent(event: SDKPartialAssistantMessage["event"]): ClaudeCodeResult | undefined {
    switch (event.type) {
      case "message_start": {
        const { input_tokens: input, cache_read_input_tokens, cache_creation_input_tokens } = event.message.usage;

        this.#turns++;
        this.#isCallingTool = false;
        this.#usage.input += input;
        this.#usage.cacheRead += cache_read_input_tokens ?? 0;
        this.#usage.cacheWrite += cache_creation_input_tokens ?? 0;
        return undefined;
      }
      case "content_block_start":
        this.#isCallingTool ||= event.content_block.type === "tool_use";
        return undefined;
      case "content_block_delta":
        // With a schema the answer arrives as structured output; the text around it isn't the answer.
        if (event.delta.type === "text_delta" && !this.#run.schema) {
          this.#run.onText(event.delta.text);
        }

        if (event.delta.type === "thinking_delta" && this.#run.showThinking) {
          this.#run.onThinking?.(event.delta.thinking);
        }

        return undefined;
      case "message_delta":
        this.#usage.output += event.usage.output_tokens;

        return event.delta.stop_reason === "max_tokens" ? this.#cutShort() : undefined;
      default:
        return undefined;
    }
  }

  /**
   * Claude Code would ask for the rest of a cut answer, several times over the limit and without saying so. Only an
   * answer in a schema and a tool call are left to it: it has those written again whole.
   */
  #cutShort(): ClaudeCodeResult | undefined {
    if (this.#run.schema || this.#isCallingTool) {
      return undefined;
    }

    return {
      text: this.#texts.join(""),
      meta: {
        model: this.#model,
        signIn: "claude-login",
        stopReason: "max_tokens",
        truncated: true,
        turns: this.#turns,
        ...usageMeta(this.#usage),
      },
    };
  }

  /** A whole reply: its text, and the tools it calls. */
  #readReply({
    error,
    message,
  }: SDKAssistantMessage) {
    if (error) {
      this.#assistantError = error;
    }

    for (const block of message.content) {
      if (block.type === "text") {
        this.#texts.push(block.text);
      }

      if (block.type === "tool_use") {
        if (this.#run.lastReplyOnly) {
          this.#texts.length = 0;
        }

        this.#run.onToolUse?.(block.name, (block.input ?? {}) as Record<string, unknown>);
      }
    }
  }

  #finish(message: SDKResultMessage): ClaudeCodeResult {
    if (message.subtype !== "success" || message.is_error) {
      throw new Error(describeFailure(message, this.#run.maxTurns, this.#assistantError));
    }

    if (message.stop_reason === "refusal") {
      throw new Error("Claude declined this request.");
    }

    let text = this.#texts.join("");
    if (this.#run.schema) {
      text = JSON.stringify(message.structured_output ?? null);
      this.#run.onText(text);
    }

    return { text, meta: resultMeta(message, this.#model) };
  }
}

function describeFailure(
  message: SDKResultMessage,
  maxTurns: number,
  assistantError: string | undefined,
): string {
  if (message.subtype === "error_max_turns") {
    return `Claude reached the limit of ${maxTurns} turns before answering. Raise Max turns and run again.`;
  }

  if (message.subtype === "error_max_structured_output_retries") {
    return "Claude's reply did not match the JSON schema.";
  }

  const detail =
    message.subtype === "success" ? message.result : message.errors.join("\n") || assistantError || message.subtype;

  return isSignInError(detail) || assistantError === "authentication_failed" ? NOT_SIGNED_IN : detail;
}

/** Usage for the run log, in the same fields as Claude API runs, plus Claude Code's cost estimate. */
function resultMeta(
  result: SDKResultSuccess,
  model: string,
): Record<string, unknown> {
  return {
    model,
    signIn: "claude-login",
    stopReason: result.stop_reason,
    truncated: result.stop_reason === "max_tokens",
    turns: result.num_turns,
    inputTokens: result.usage.input_tokens,
    outputTokens: result.usage.output_tokens,
    cacheReadTokens: result.usage.cache_read_input_tokens,
    cacheWriteTokens: result.usage.cache_creation_input_tokens,
    estimatedCostUsd: result.total_cost_usd,
  };
}
