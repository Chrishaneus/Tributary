// scripts/mcp-stdio.js in a process of its own, in front of a stand-in for the built app: see start-script.test.ts.
import { newFolder } from "#lib/testing/test-folder.ts";
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import {
  copyFileSync,
  mkdirSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { createInterface } from "node:readline";
import {
  afterEach,
  beforeEach,
  expect,
  it,
} from "vitest";

/** Never answers "slow", and says on the other calls how many slow ones were given up. */
const HANDLER = `
let started = 0;
let stopped = 0;

export function handler(request, response) {
  let body = "";
  request.on("data", (piece) => (body += piece)).on("end", () => {
    const { id, method } = JSON.parse(body);
    if (method === "slow") {
      started++;
      response.on("close", () => stopped++);
      return;
    }

    response.end(JSON.stringify({ jsonrpc: "2.0", id, result: { started, stopped, limit: process.env.BODY_SIZE_LIMIT } }));
  });
}
`;

let child: ChildProcessWithoutNullStreams;
let answers: {
  id: unknown;
  result: Record<string, unknown>;
}[];

beforeEach(() => {
  const folder = newFolder();
  for (const name of ["scripts", "electron", "build"]) {
    mkdirSync(path.join(folder, name));
  }

  writeFileSync(path.join(folder, "package.json"), '{"type": "module"}');
  writeFileSync(path.join(folder, "build/handler.js"), HANDLER);
  copyFileSync("scripts/mcp-stdio.js", path.join(folder, "scripts/mcp-stdio.js"));
  copyFileSync("electron/mcp-stdio.js", path.join(folder, "electron/mcp-stdio.js"));

  answers = [];
  child = spawn(process.execPath, [path.join(folder, "scripts/mcp-stdio.js")], { env: {} });
  createInterface({ input: child.stdout }).on("line", (line) => answers.push(JSON.parse(line)));
});

afterEach(() => child.kill("SIGKILL"));

const say = (message: object) =>
  child.stdin.write(
    `${JSON.stringify({
      jsonrpc: "2.0",
      ...message,
    })}\n`,
  );

/** What the app says about the slow calls. */
async function status(id: string) {
  say({
    id,
    method: "status",
  });
  await expect.poll(() => answers.some((answer) => answer.id === id), { timeout: 5000 }).toBe(true);

  return answers.find((answer) => answer.id === id)!.result;
}

it("stops a call that the client cancels, without answering it, and leaves the others going", async () => {
  say({
    id: 1,
    method: "slow",
  });
  say({
    id: 2,
    method: "slow",
  });

  let asked = 0;

  await expect.poll(async () => (await status(`before ${asked++}`)).started, { timeout: 5000 }).toBe(2);
  say({
    method: "notifications/cancelled",
    params: { requestId: 1 },
  });
  await expect.poll(async () => (await status(`after ${asked++}`)).stopped, { timeout: 5000 }).toBe(1);
  expect(answers.filter(({ id }) => id === 1 || id === 2)).toEqual([]);
  expect((await status("last")).limit).toBe("10M");
});
