import type { ClaudeCodeRun, ClaudeCodeResult } from "#lib/server/claude/types.ts";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import type { CanUseTool } from "@anthropic-ai/claude-agent-sdk";
import {
  isSignInError,
  NOT_SIGNED_IN,
  SessionReader,
} from "#lib/server/claude/session-reader.ts";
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

  const reader = new SessionReader(run);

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
      const result = reader.read(message);
      if (result) {
        return result;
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
