import type { ClaudeCodeRun, ClaudeCodeResult } from "#lib/server/claude/types.ts";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import type { CanUseTool, SDKResultMessage, SDKResultSuccess } from "@anthropic-ai/claude-agent-sdk";
import { noUsage, usageMeta } from "#lib/server/claude/usage.ts";
import { CREDENTIALS_HINT } from "#lib/server/claude/errors.ts";
import { assertAllowed, type NetworkPolicy } from "#lib/server/security";

/*
 * Claude through the Claude Agent SDK, which runs Claude Code as a library. Claude Code signs in with
 * the Claude login on this machine (`claude`, then /login), so Claude nodes work without an API key.
 */

const require = createRequire(import.meta.url);
let executable: string | null | undefined;

/**
 * The Claude Code binary from the SDK's per-platform package, or undefined when it isn't installed
 * (the Docker image leaves it out). In the packaged desktop app it runs from app.asar.unpacked,
 * because executables can't be started from inside the archive.
 */
export function claudeCodeExecutable(): string | undefined {
  if (executable === undefined) {
    executable = findExecutable() ?? null;
  }

  return executable ?? undefined;
}

function findExecutable(): string | undefined {
  const target = `${process.platform}-${process.arch}`;
  for (const suffix of [target, `${target}-musl`]) {
    try {
      const folder = path.dirname(require.resolve(`@anthropic-ai/claude-agent-sdk-${suffix}/package.json`));
      const binary = path.join(folder, process.platform === "win32" ? "claude.exe" : "claude");

      return binary.replace(`app.asar${path.sep}`, `app.asar.unpacked${path.sep}`);
    } catch {
      // Not installed for this platform; try the next one.
    }
  }

  return undefined;
}

/** Variables Claude Code never gets: the app's secrets, and API credentials that would replace the login. */
const HIDDEN_ENV = /^(SECRET_|ANTHROPIC_API_KEY$|ANTHROPIC_AUTH_TOKEN$|APP_PASSWORD$|MCP_TOKEN$)/;

/** The environment for Claude Code: this process's, without secrets, and with the output limit. */
export function claudeCodeEnv(
  maxTokens: number,
  env: NodeJS.ProcessEnv = process.env,
): Record<string, string> {
  const kept = Object.entries(env).filter(
    (entry): entry is [string, string] => entry[1] !== undefined && !HIDDEN_ENV.test(entry[0]),
  );
  return {
    ...Object.fromEntries(kept),
    CLAUDE_AGENT_SDK_CLIENT_APP: "ai-workflow-automation/0.1.0",
    CLAUDE_CODE_MAX_OUTPUT_TOKENS: String(maxTokens),
  };
}

/** What Claude Code says when its login is missing or expired. */
const SIGN_IN_PROBLEM =
  /not logged in|please run \/login|invalid api key|authentication_error|authentication_failed|oauth/i;

/** Claude Code couldn't sign in: no Claude login on this machine, or it expired. */
export function isSignInError(text: string): boolean {
  return SIGN_IN_PROBLEM.test(text);
}

export const NOT_SIGNED_IN = `Claude Code isn't signed in on this machine. ${CREDENTIALS_HINT}`;

const denyAll: CanUseTool = async () => ({ behavior: "deny", message: "This tool isn't available here." });

/**
 * Allows only the named tools. Claude Code's WebFetch fetches from this machine (the API's web fetch
 * runs on Anthropic's servers), so its URL has to pass the same network rules as HTTP nodes.
 */
export function allowOnly(
  names: string[],
  policy: NetworkPolicy,
): CanUseTool {
  return async (
    name,
    input,
  ) => {
    if (!names.includes(name)) {
      return { behavior: "deny", message: "This tool isn't available here." };
    }

    if (name === "WebFetch") {
      try {
        await assertAllowed(new URL(String(input.url)), policy);
      } catch (error) {
        return { behavior: "deny", message: `This URL can't be fetched: ${(error as Error).message}` };
      }
    }

    return { behavior: "allow", updatedInput: input };
  };
}

/** Runs one Claude Code query with no settings, memory or tools from this machine beyond the ones named. */
export async function runClaudeCode(run: ClaudeCodeRun): Promise<ClaudeCodeResult> {
  const { query } = await import("@anthropic-ai/claude-agent-sdk");
  const abortController = new AbortController();
  const abort = () => abortController.abort();
  if (run.signal.aborted) {
    abort();
  } else {
    run.signal.addEventListener("abort", abort, { once: true });
  }

  let model = run.model;
  const texts: string[] = [];
  let assistantError: string | undefined;
  const usage = noUsage();
  let turns = 0;
  let isCallingTool = false;

  try {
    const session = query({
      prompt: run.prompt,
      options: {
        model: run.model,
        abortController,
        systemPrompt: run.system,
        effort: run.effort,
        thinking: { type: "adaptive", display: run.showThinking ? "summarized" : "omitted" },
        maxTurns: run.maxTurns,
        tools: run.builtinTools ?? [],
        ...(run.mcpServers ? { mcpServers: run.mcpServers } : {}),
        ...(run.schema ? { outputFormat: { type: "json_schema" as const, schema: run.schema } } : {}),
        permissionMode: "default",
        canUseTool: run.canUseTool ?? denyAll,
        includePartialMessages: true,
        // Nothing from this machine's Claude Code setup: no settings, CLAUDE.md, MCP servers or history.
        settingSources: [],
        strictMcpConfig: true,
        persistSession: false,
        cwd: os.tmpdir(),
        env: claudeCodeEnv(run.maxTokens),
        pathToClaudeCodeExecutable: claudeCodeExecutable(),
      },
    });

    for await (const message of session) {
      if (message.type === "system" && message.subtype === "init") {
        model = message.model;
      } else if (message.type === "stream_event" && message.parent_tool_use_id === null) {
        const event = message.event;
        if (event.type === "message_start") {
          const { input_tokens: input, cache_read_input_tokens, cache_creation_input_tokens } = event.message.usage;

          turns++;
          isCallingTool = false;
          usage.input += input;
          usage.cacheRead += cache_read_input_tokens ?? 0;
          usage.cacheWrite += cache_creation_input_tokens ?? 0;
        } else if (event.type === "content_block_start") {
          isCallingTool ||= event.content_block.type === "tool_use";
        } else if (event.type === "message_delta") {
          usage.output += event.usage.output_tokens;
          // Claude Code would ask for the rest, several times over the limit and without saying so. Only an answer
          // in a schema and a tool call are left to it: it has those written again whole.
          if (
            event.delta.stop_reason === "max_tokens" &&
            !run.schema &&
            !isCallingTool
          ) {
            return {
              text: texts.join(""),
              meta: {
                model,
                signIn: "claude-login",
                stopReason: "max_tokens",
                truncated: true,
                turns,
                ...usageMeta(usage),
              },
            };
          }
        }

        if (event.type !== "content_block_delta") {
          continue;
        }

        // With a schema the answer arrives as structured output; the text around it isn't the answer.
        if (event.delta.type === "text_delta" && !run.schema) {
          run.onText(event.delta.text);
        }

        if (event.delta.type === "thinking_delta" && run.showThinking) {
          run.onThinking?.(event.delta.thinking);
        }
      } else if (message.type === "assistant" && message.parent_tool_use_id === null) {
        if (message.error) {
          assistantError = message.error;
        }

        for (const block of message.message.content) {
          if (block.type === "text") {
            texts.push(block.text);
          }

          if (block.type === "tool_use") {
            if (run.lastReplyOnly) {
              texts.length = 0;
            }

            run.onToolUse?.(block.name, (block.input ?? {}) as Record<string, unknown>);
          }
        }
      } else if (message.type === "result") {
        if (message.subtype === "success" && !message.is_error) {
          if (message.stop_reason === "refusal") {
            throw new Error("Claude declined this request.");
          }

          let text = texts.join("");
          if (run.schema) {
            text = JSON.stringify(message.structured_output ?? null);
            run.onText(text);
          }

          return { text, meta: resultMeta(message, model) };
        }

        throw new Error(describeFailure(message, run.maxTurns, assistantError));
      }
    }

    throw new Error("Claude Code stopped without a result.");
  } catch (error) {
    if (run.signal.aborted) {
      throw error;
    }

    const text = (error as Error).message ?? String(error);
    if (text !== NOT_SIGNED_IN && isSignInError(text)) {
      throw new Error(NOT_SIGNED_IN, { cause: error });
    }

    throw error;
  } finally {
    run.signal.removeEventListener("abort", abort);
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
