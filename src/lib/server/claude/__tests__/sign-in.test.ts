import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { beforeEach, expect, it, vi } from "vitest";

const env = vi.hoisted(() => ({ ANTHROPIC_API_KEY: undefined as string | undefined, CLAUDE_SIGN_IN: "auto" }));

vi.mock("$app/env/private", () => env);

const claudeCode = vi.hoisted(() => ({ executable: "/usr/bin/claude" as string | undefined }));

vi.mock("#lib/server/claude/claude-code.ts", () => ({ claudeCodeExecutable: () => claudeCode.executable }));

const { hasApiCredentials, signIn } = await import("#lib/server/claude/sign-in.ts");

const emptyConfig = () => ({ XDG_CONFIG_HOME: mkdtempSync(path.join(os.tmpdir(), "sign-in-")) });

beforeEach(() => {
  env.ANTHROPIC_API_KEY = undefined;
  env.CLAUDE_SIGN_IN = "auto";
  claudeCode.executable = "/usr/bin/claude";
});

it("finds API credentials in a key, a token, a profile name or an `ant auth login` profile", () => {
  expect(hasApiCredentials(emptyConfig())).toBe(false);
  expect(
    hasApiCredentials({
      ...emptyConfig(),
      ANTHROPIC_API_KEY: "k",
    }),
  ).toBe(true);
  expect(
    hasApiCredentials({
      ...emptyConfig(),
      ANTHROPIC_AUTH_TOKEN: "t",
    }),
  ).toBe(true);
  expect(
    hasApiCredentials({
      ...emptyConfig(),
      ANTHROPIC_PROFILE: "work",
    }),
  ).toBe(true);

  const config = emptyConfig();

  mkdirSync(path.join(config.XDG_CONFIG_HOME, "anthropic"));
  expect(hasApiCredentials(config)).toBe(false); // an empty folder holds no profile
  writeFileSync(path.join(config.XDG_CONFIG_HOME, "anthropic", "config.json"), "{}");
  expect(hasApiCredentials(config)).toBe(true);
});

it("uses the key from .env", () => {
  env.ANTHROPIC_API_KEY = "from-dotenv";
  expect(hasApiCredentials(emptyConfig())).toBe(true);
});

it("picks the sign-in that CLAUDE_SIGN_IN names", () => {
  env.CLAUDE_SIGN_IN = "claude-login";
  env.ANTHROPIC_API_KEY = "k";
  expect(signIn()).toBe("claude-login");
  env.CLAUDE_SIGN_IN = "api";
  claudeCode.executable = undefined;
  expect(signIn()).toBe("api");
});

it("in auto mode, keeps API credentials first and needs Claude Code for the login", () => {
  env.ANTHROPIC_API_KEY = "k";
  expect(signIn()).toBe("api");
  env.ANTHROPIC_API_KEY = undefined;
  claudeCode.executable = undefined;
  expect(signIn()).toBe("api");
});
