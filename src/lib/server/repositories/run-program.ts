import type { ProgramResult, ProgramRun } from "#lib/server/repositories/types.ts";
import {
  execFile,
  spawn,
  type ChildProcess,
} from "node:child_process";

const IS_WINDOWS = process.platform === "win32";

/** How long a stopped program gets to clean up after itself before it's ended. */
const STOP_GRACE_MS = 2000;

/** How long the last output gets to arrive after a program has ended. */
const OUTPUT_GRACE_MS = 1000;

/** Signals a program and everything it started. */
function signalTree(
  { pid }: ChildProcess,
  signal: "SIGTERM" | "SIGKILL",
): void {
  if (!pid) {
    return;
  }

  if (IS_WINDOWS) {
    execFile("taskkill", ["/pid", String(pid), "/T", "/F"], () => {});
    return;
  }

  try {
    // It was started as the leader of a process group, which its own programs belong to.
    process.kill(-pid, signal);
  } catch {
    // They've all ended.
  }
}

/** Keeps the start or the end of a text that arrives in pieces. */
class LimitedText {
  text = "";
  isCut = false;
  readonly #limit: number;
  readonly #keep: ProgramRun["keep"];

  constructor(
    limit: number,
    keep: ProgramRun["keep"],
  ) {
    this.#limit = limit;
    this.#keep = keep;
  }

  add(piece: string): void {
    const whole = this.text + piece;

    this.isCut ||= whole.length > this.#limit;
    this.text = this.#keep === "start" ? whole.slice(0, this.#limit) : whole.slice(-this.#limit);
  }
}

/**
 * Runs a program without a shell, and waits for it. It ends, with everything it started, when the run is
 * cancelled or it takes too long, and what it leaves running in the background ends with it. Throws when it can't start
 * or the run is cancelled; an exit code other than 0 is a result.
 */
export async function runProgram({
  program,
  args,
  cwd,
  env,
  signal,
  timeoutMs,
  maxCharacters,
  keep,
}: ProgramRun): Promise<ProgramResult> {
  signal.throwIfAborted();

  const child = spawn(program, args, {
    cwd,
    env,
    stdio: ["ignore", "pipe", "pipe"],
    detached: !IS_WINDOWS,
    windowsHide: true,
    // npm and the like are .cmd files there, which only start through the shell. Commands come from the settings.
    shell: IS_WINDOWS && program !== "git",
  });
  const stdout = new LimitedText(maxCharacters, keep);
  const output = new LimitedText(maxCharacters, keep);

  child.stdout.setEncoding("utf8").on("data", (piece: string) => {
    stdout.add(piece);
    output.add(piece);
  });
  child.stderr.setEncoding("utf8").on("data", (piece: string) => output.add(piece));

  let timedOut = false;
  let killTimer: NodeJS.Timeout | undefined;
  let outputTimer: NodeJS.Timeout | undefined;
  const stop = () => {
    signalTree(child, "SIGTERM");
    killTimer = setTimeout(() => signalTree(child, "SIGKILL"), STOP_GRACE_MS);
  };
  const timer = setTimeout(() => {
    timedOut = true;
    stop();
  }, timeoutMs);

  signal.addEventListener("abort", stop, { once: true });

  try {
    const exitCode = await new Promise<number | null>((resolve, reject) => {
      child.once("error", reject);
      // What it left running could keep its output open, and "close" from coming. A server that moved to a process group
      // of its own isn't reached by the signal, so the output is closed on this side too.
      child.once("exit", () => {
        signalTree(child, "SIGKILL");
        outputTimer = setTimeout(() => {
          child.stdout.destroy();
          child.stderr.destroy();
        }, OUTPUT_GRACE_MS);
      });
      child.once("close", resolve);
    });

    signal.throwIfAborted();

    return {
      exitCode,
      stdout: stdout.text,
      output: output.text,
      isCut: output.isCut,
      timedOut,
    };
  } finally {
    clearTimeout(timer);
    clearTimeout(killTimer);
    clearTimeout(outputTimer);
    signal.removeEventListener("abort", stop);
  }
}
