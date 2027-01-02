// Runs a repository's commands in a Docker container instead of as the person who runs the app. A command gets the
// worktree, a home folder of its own and nothing else of this machine.
import { randomBytes } from "node:crypto";
import { mkdir } from "node:fs/promises";
import { dockerEnvironment } from "#lib/server/repositories/environment.ts";
import { runProgram } from "#lib/server/repositories/run-program.ts";
import type { ProgramResult } from "#lib/server/repositories/types.ts";

const WORK_FOLDER = "/workspace";
const HOME = "/tributary-home";
const DOCKER_TIMEOUT_MS = 30_000;
/** An image can be several gigabytes. */
const PULL_TIMEOUT_MS = 30 * 60_000;
const MAX_MESSAGE_CHARACTERS = 2000;
/** Plenty for test runners, and too few to bring the computer down. */
const MAX_PROCESSES = 2048;

/** Docker's exit codes for a container that couldn't start; a command can also end with these itself. */
const NOT_STARTED = new Set([125, 126, 127]);

/** The home folder that a worktree's commands share, beside it. What setup installs there is there for the tests. */
export const containerHome = (folder: string) => `${folder}.home`;

const mount = (
  source: string,
  target: string,
  isReadOnly = false,
) => ["--mount", `type=bind,"source=${source}",target=${target}${isReadOnly ? ",readonly" : ""}`];

/** The arguments that start a command in a container. */
export function containerArguments({
  name,
  image,
  folder,
  user,
  hasNetwork,
  command: [program, ...args],
}: {
  name: string;
  image: string;
  folder: string;
  /** "id:group", so files it makes belong to the person. Empty where Docker sees to that. */
  user: string;
  hasNetwork: boolean;
  command: string[];
}): string[] {
  return [
    "run",
    "--rm",
    "--init",
    "--pull=never",
    `--name=${name}`,
    ...(user ? [`--user=${user}`] : []),
    "--cap-drop=ALL",
    "--security-opt=no-new-privileges",
    `--pids-limit=${MAX_PROCESSES}`,
    `--network=${hasNetwork ? "bridge" : "none"}`,
    ...mount(folder, WORK_FOLDER),
    // Says where the repository is. Changed, it could make git run programs outside the container later.
    ...mount(`${folder}/.git`, `${WORK_FOLDER}/.git`, true),
    ...mount(containerHome(folder), HOME),
    `--workdir=${WORK_FOLDER}`,
    "--env=CI=1",
    `--env=HOME=${HOME}`,
    // Where Go and Rust keep downloads, which their images put where only root can write.
    `--env=GOPATH=${HOME}/go`,
    `--env=CARGO_HOME=${HOME}/.cargo`,
    `--entrypoint=${program}`,
    image,
    ...args,
  ];
}

const docker = (
  args: string[],
  signal: AbortSignal,
  timeoutMs = DOCKER_TIMEOUT_MS,
) =>
  runProgram({
    program: "docker",
    args,
    cwd: process.cwd(),
    env: dockerEnvironment(),
    signal,
    timeoutMs,
    maxCharacters: MAX_MESSAGE_CHARACTERS,
    keep: "end",
  });

/** Checks that Docker answers, and returns the user containers should run as. */
export async function containerUser(signal: AbortSignal): Promise<string> {
  const { exitCode, stdout, output } = await docker(
    ["info", "--format", "{{.ServerVersion}} {{json .SecurityOptions}}"],
    signal,
  ).catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") {
      throw new Error("This repository's commands run in a container, which needs Docker. It isn't installed here.", {
        cause: error,
      });
    }

    throw error;
  });
  // Without a running Docker, the version is empty and the code can still be 0.
  if (exitCode !== 0 || !/^\d/.test(stdout)) {
    throw new Error(
      `This repository's commands run in a container, but Docker doesn't answer. Is it running?\n${output.trim()}`,
    );
  }

  if (!process.getuid || !process.getgid) {
    return "";
  }

  // There, root in the container is the person outside it.
  return stdout.includes("name=rootless") ? "0:0" : `${process.getuid()}:${process.getgid()}`;
}

/** Downloads an image unless it's here already. */
export async function getImage(
  image: string,
  signal: AbortSignal,
  onProgress: (line: string) => void,
): Promise<void> {
  const { exitCode } = await docker(["image", "inspect", "--format", "{{.Id}}", image], signal);
  if (exitCode === 0) {
    return;
  }

  onProgress(`Downloading the image ${image}`);

  const pulled = await docker(["pull", "--quiet", image], signal, PULL_TIMEOUT_MS);
  if (pulled.exitCode !== 0) {
    throw new Error(`Couldn't download the image ${image}: ${pulled.output.trim() || "it took too long."}`);
  }
}

/** Runs one command in a new container, which ends with it, with the run, or when it takes too long. */
export async function runInContainer({
  image,
  folder,
  user,
  hasNetwork,
  command,
  signal,
  timeoutMs,
  maxCharacters,
}: {
  image: string;
  folder: string;
  user: string;
  hasNetwork: boolean;
  command: string[];
  signal: AbortSignal;
  timeoutMs: number;
  maxCharacters: number;
}): Promise<ProgramResult> {
  const name = `tributary-${randomBytes(8).toString("hex")}`;

  await mkdir(containerHome(folder), { recursive: true });
  try {
    const result = await runProgram({
      program: "docker",
      args: containerArguments({
        name,
        image,
        folder,
        user,
        hasNetwork,
        command,
      }),
      cwd: folder,
      env: dockerEnvironment(),
      signal,
      timeoutMs,
      maxCharacters,
      keep: "end",
    });
    const didNotStart = NOT_STARTED.has(result.exitCode ?? 0) && /^(?:docker: |\[FATAL tini)/m.test(result.output);
    if (didNotStart) {
      throw new Error(`Couldn't run "${command.join(" ")}" in ${image}: ${result.output.trim()}`);
    }

    return result;
  } finally {
    // Ending Docker's own program doesn't always end the container.
    await docker(["rm", "--force", name], AbortSignal.timeout(DOCKER_TIMEOUT_MS)).catch(() => {});
  }
}
