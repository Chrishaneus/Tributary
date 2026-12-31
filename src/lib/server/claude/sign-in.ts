import { readdirSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { ANTHROPIC_API_KEY, CLAUDE_SIGN_IN } from "$app/env/private";
import { claudeCodeExecutable } from "#lib/server/claude/claude-code.ts";

/** "api": the Anthropic SDK with an API key or `ant` profile. "claude-login": Claude Code's login on this machine. */
export type SignIn = "api" | "claude-login";

/** Whether the Anthropic SDK can find credentials: a key, a token, or an `ant auth login` profile. */
export function hasApiCredentials(env: NodeJS.ProcessEnv = process.env): boolean {
  if (
    ANTHROPIC_API_KEY ||
    env.ANTHROPIC_API_KEY ||
    env.ANTHROPIC_AUTH_TOKEN ||
    env.ANTHROPIC_PROFILE
  ) {
    return true;
  }

  const configFolder = path.join(env.XDG_CONFIG_HOME || path.join(os.homedir(), ".config"), "anthropic");
  try {
    return readdirSync(configFolder).length > 0;
  } catch {
    return false;
  }
}

/**
 * Which way Claude nodes sign in. With CLAUDE_SIGN_IN=auto, API credentials win; without them the
 * Claude Code login is used, as long as the Claude Code binary is installed (the Docker image has none).
 * Checked on every call, so `ant auth login` takes effect without a restart.
 */
export function signIn(): SignIn {
  if (CLAUDE_SIGN_IN === "api" || CLAUDE_SIGN_IN === "claude-login") {
    return CLAUDE_SIGN_IN;
  }

  return hasApiCredentials() || !claudeCodeExecutable() ? "api" : "claude-login";
}
