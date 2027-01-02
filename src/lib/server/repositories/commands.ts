import { splitCommand } from "#lib/common/repositories/commands.ts";
import type { RepositorySettings } from "#lib/common/types";
import {
  containerUser,
  getImage,
  runInContainer,
} from "#lib/server/repositories/container.ts";
import { commandEnvironment } from "#lib/server/repositories/environment.ts";
import { runProgram } from "#lib/server/repositories/run-program.ts";
import type { CommandResult, CommandRunner } from "#lib/server/repositories/types.ts";

/** What's kept of each command's output: the end, where test runners say what failed. */
const MAX_OUTPUT_CHARACTERS = 20_000;

/** Runs commands as the person who runs the app, or in a container when the settings have an image. */
async function runnerFor({
  settings: { image, timeoutMinutes },
  folder,
  hasNetwork,
  signal,
  onProgress,
}: {
  settings: RepositorySettings;
  folder: string;
  hasNetwork: boolean;
  signal: AbortSignal;
  onProgress: (line: string) => void;
}): Promise<CommandRunner> {
  const limits = { signal, timeoutMs: timeoutMinutes * 60_000, maxCharacters: MAX_OUTPUT_CHARACTERS };
  if (!image) {
    return ([program, ...args]) =>
      runProgram({
        ...limits,
        program,
        args,
        cwd: folder,
        env: commandEnvironment(),
        keep: "end",
      });
  }

  const user = await containerUser(signal);

  await getImage(image, signal, onProgress);
  onProgress(`Using a container of ${image}${hasNetwork ? "" : ", without a network"}`);

  return (command) =>
    runInContainer({
      ...limits,
      image,
      folder,
      user,
      hasNetwork,
      command,
    });
}

/** Runs commands from a repository's settings in a worktree, up to the first that fails. */
export async function runCommands({
  commands,
  settings,
  folder,
  hasNetwork = true,
  signal,
  onProgress,
}: {
  commands: string[];
  settings: RepositorySettings;
  folder: string;
  /** Whether a container gets the network. Without one, commands have it as the person does. */
  hasNetwork?: boolean;
  signal: AbortSignal;
  onProgress: (line: string) => void;
}): Promise<CommandResult[]> {
  const results: CommandResult[] = [];
  if (!commands.length) {
    return results;
  }

  const run = await runnerFor({
    settings,
    folder,
    hasNetwork,
    signal,
    onProgress,
  });
  for (const command of commands) {
    onProgress(`Running ${command}`);

    const parts = splitCommand(command);
    const startedAt = Date.now();
    const { exitCode, output, timedOut } = await run(parts).catch((error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT") {
        throw new Error(`Couldn't run "${command}": there's no program called ${parts[0]} here.`, { cause: error });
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
