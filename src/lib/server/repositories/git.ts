import { MAX_FILE_BYTES } from "#lib/common/constants";
import { isHttpRemote } from "#lib/common/repositories/checks.ts";
import { gitEnvironment } from "#lib/server/repositories/environment.ts";
import { runProgram } from "#lib/server/repositories/run-program.ts";
import type { ProgramResult, Remote } from "#lib/server/repositories/types.ts";
import os from "node:os";

/** For tidying up, which has a limit of its own, since the run it's for may have been stopped. */
export const CLEAN_UP_TIMEOUT_MS = 60_000;

/** Fetching a large repository for the first time takes a while. */
const GIT_TIMEOUT_MS = 15 * 60_000;
const MAX_ERROR_CHARACTERS = 1000;
const TOKEN_VARIABLE = "TRIBUTARY_GIT_TOKEN";
/** GitHub, GitLab and others take any user name with a token. */
const TOKEN_USER = "x-access-token";

/**
 * Settings for every call. Hooks don't run: they're programs, and a worktree's come with its repository.
 * Commits aren't signed, since signing can ask for a passphrase.
 */
const SETTINGS = [
  `core.hooksPath=${os.devNull}`,
  "core.fsmonitor=false",
  "core.quotePath=false",
  "commit.gpgSign=false",
  "diff.noprefix=false",
  "diff.mnemonicPrefix=false",
];

/** Settings that give the remote's own host the token, which stays out of the arguments and the address. */
function tokenSettings({
  address,
  token,
}: Remote): string[] {
  if (!token || !isHttpRemote(address)) {
    return [];
  }

  const { origin } = new URL(address);
  const helper = `!f() { test "$1" = get && printf 'username=${TOKEN_USER}\\npassword=%s\\n' "$${TOKEN_VARIABLE}"; }; f`;

  // The empty one drops the machine's own helpers, which could answer with another account.
  return ["credential.helper=", `credential.${origin}.helper=${helper}`];
}

/** Hides the token in git's messages, also as it's sent: a server's error can quote the request. */
function hideToken(
  text: string,
  token: string,
): string {
  if (!token) {
    return text;
  }

  const sent = Buffer.from(`${TOKEN_USER}:${token}`).toString("base64");

  return [token, encodeURIComponent(token), sent].reduce(
    (hidden, form) => hidden.replaceAll(form, "[the token]"),
    text,
  );
}

async function start({
  args,
  cwd,
  signal,
  remote = { address: "", token: "" },
}: {
  args: string[];
  cwd: string;
  signal: AbortSignal;
  remote?: Remote;
}): Promise<ProgramResult> {
  const settings = [...SETTINGS, ...tokenSettings(remote)].flatMap((setting) => ["-c", setting]);
  try {
    return await runProgram({
      program: "git",
      args: [...settings, ...args],
      cwd,
      env: { ...gitEnvironment(), ...(remote.token ? { [TOKEN_VARIABLE]: remote.token } : {}) },
      signal,
      timeoutMs: GIT_TIMEOUT_MS,
      maxCharacters: MAX_FILE_BYTES,
      keep: "start",
    });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      throw new Error(`Couldn't start git: it isn't installed where the app runs, or the folder ${cwd} is gone.`, {
        cause: error,
      });
    }

    throw error;
  }
}

/** Runs git in a folder and returns what it printed. Throws with git's message when it fails. */
export async function git(call: Parameters<typeof start>[0]): Promise<string> {
  const { exitCode, stdout, output, isCut, timedOut } = await start(call);
  const [action] = call.args;
  if (timedOut) {
    throw new Error(`git ${action} took longer than ${GIT_TIMEOUT_MS / 60_000} minutes and was stopped.`);
  }

  if (exitCode !== 0) {
    const message = hideToken(output.trim(), call.remote?.token ?? "").slice(-MAX_ERROR_CHARACTERS);
    throw new Error(`git ${action} failed: ${message || `exit code ${exitCode}`}`);
  }

  if (isCut) {
    throw new Error(
      `git ${action} printed more than ${MAX_FILE_BYTES / 1024 / 1024} MB, which is too much to pass on.`,
    );
  }

  return stdout;
}

/** Whether a git command succeeds, for the ones that answer with their exit code. */
export const gitSucceeds = async (call: Parameters<typeof start>[0]): Promise<boolean> =>
  (await start(call)).exitCode === 0;
