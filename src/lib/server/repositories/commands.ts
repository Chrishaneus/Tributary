import { splitCommand } from "#lib/common/repositories/commands.ts";
import type { RepositorySettings } from "#lib/common/types";
import { commandEnvironment } from "#lib/server/repositories/environment.ts";
import { runProgram } from "#lib/server/repositories/run-program.ts";
import type { CommandResult } from "#lib/server/repositories/types.ts";

/** What's kept of each command's output: the end, where test runners say what failed. */
const MAX_OUTPUT_CHARACTERS = 20_000;

/** Runs commands from a repository's settings in a worktree, up to the first that fails. */
export async function runCommands({
  commands,
  folder,
  timeoutMinutes,
  signal,
  onProgress,
}: {
  commands: string[];
  folder: string;
  timeoutMinutes: RepositorySettings["timeoutMinutes"];
  signal: AbortSignal;
  onProgress: (line: string) => void;
}): Promise<CommandResult[]> {
  const results: CommandResult[] = [];
  for (const command of commands) {
    onProgress(`Running ${command}`);

    const [program, ...args] = splitCommand(command);
    const startedAt = Date.now();
    const { exitCode, output, timedOut } = await runProgram({
      program,
      args,
      cwd: folder,
      env: commandEnvironment(),
      signal,
      timeoutMs: timeoutMinutes * 60_000,
      maxCharacters: MAX_OUTPUT_CHARACTERS,
      keep: "end",
    }).catch((error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT") {
        throw new Error(`Couldn't run "${command}": there's no program called ${program} here.`, { cause: error });
      }

      throw error;
    });
    const seconds = Math.round((Date.now() - startedAt) / 100) / 10;
    const passed = exitCode === 0 && !timedOut;

    results.push({
      command,
      passed,
      exitCode,
      seconds,
      timedOut,
      output,
    });
    onProgress(`${command}: ${describeEnd(passed, timedOut, exitCode)} after ${seconds} seconds`);
    if (!passed) {
      break;
    }
  }

  return results;
}

function describeEnd(
  passed: boolean,
  timedOut: boolean,
  exitCode: number | null,
): string {
  if (passed) {
    return "passed";
  }

  return timedOut ? "stopped for taking too long" : `failed with exit code ${exitCode}`;
}
