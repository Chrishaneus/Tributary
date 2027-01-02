import { runProgram } from "#lib/server/repositories/run-program.ts";
import { expect, it } from "vitest";

it("doesn't wait for a server that a command left running in a process group of its own", async () => {
  const startsServer = `
    const { spawn } = require("node:child_process");
    const server = spawn(process.execPath, ["-e", "setTimeout(() => {}, 15000)"], { detached: true, stdio: "inherit" });
    server.unref();
    console.log(server.pid);
  `;
  const started = Date.now();
  const { exitCode, stdout } = await runProgram({
    program: process.execPath,
    args: ["-e", startsServer],
    cwd: process.cwd(),
    env: {},
    signal: new AbortController().signal,
    timeoutMs: 10_000,
    maxCharacters: 1000,
    keep: "end",
  });

  process.kill(Number(stdout));
  expect(exitCode).toBe(0);
  expect(Date.now() - started).toBeLessThan(5000);
});
