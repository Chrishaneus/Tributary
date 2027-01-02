// scripts/start.js in a process of its own, in front of a stand-in for the built app: the script imports
// ../build, so a copy of it runs in a temporary folder.
import { newFolder } from "#lib/testing/test-folder.ts";
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import {
  copyFileSync,
  mkdirSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:net";
import path from "node:path";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
} from "vitest";

/** Answers with what the script tells the app; /slow takes a moment to finish its answer. */
const HANDLER = `
process.once("sveltekit:shutdown", () => process.emit("tributary:closed"));

export function handler(request, response) {
  if (request.url === "/slow") {
    response.write("started,");
    setTimeout(() => response.end("finished"), 300);
    return;
  }

  response.end(JSON.stringify({
    protocol: request.headers["x-forwarded-proto"],
    hostHeader: process.env.HOST_HEADER,
    fromEnvFile: process.env.FROM_ENV_FILE,
    chosenTwice: process.env.CHOSEN_TWICE,
    sizeLimit: process.env.BODY_SIZE_LIMIT,
  }));
}
`;

let folder: string;
let running: ChildProcessWithoutNullStreams | undefined;

beforeEach(() => {
  folder = newFolder();
  mkdirSync(path.join(folder, "scripts"));
  mkdirSync(path.join(folder, "build"));
  writeFileSync(path.join(folder, "package.json"), '{"type": "module"}');
  copyFileSync("scripts/start.js", path.join(folder, "scripts/start.js"));
  writeFileSync(path.join(folder, "build/handler.js"), HANDLER);
});

afterEach(() => running?.kill("SIGKILL"));

/** Starts the script with only these settings; resolves once it has printed `until`. */
async function start(
  env: Record<string, string>,
  until: RegExp,
) {
  const child = spawn(process.execPath, ["scripts/start.js"], {
    cwd: folder,
    env,
  });
  const exited = new Promise<number | null>((resolve) => child.once("exit", resolve));
  let printed = "";

  running = child;
  await new Promise<void>((resolve, reject) => {
    const read = (chunk: Buffer) => {
      printed += chunk.toString();
      if (until.test(printed)) {
        resolve();
      }
    };

    child.stdout.on("data", read);
    child.stderr.on("data", read);
    void exited.then((code) => reject(new Error(`It stopped with code ${code}: ${printed}`)));
  });

  return { child, exited, printed: () => printed };
}

/** PORT=0 takes any free port, which the script doesn't print, so tests that call the server choose one. */
async function freePort(): Promise<number> {
  const server = createServer();

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as { port: number };

  await new Promise((resolve) => server.close(resolve));

  return port;
}

describe("npm start", () => {
  it("listens on this machine only, as plain HTTP, with .env behind the real environment", async () => {
    writeFileSync(path.join(folder, ".env"), "FROM_ENV_FILE=yes\nCHOSEN_TWICE=file\n");
    const port = await freePort();
    const { printed } = await start(
      {
        PORT: String(port),
        CHOSEN_TWICE: "environment",
      },
      /Listening/,
    );

    expect(printed().trim()).toBe(`Listening on http://127.0.0.1:${port}`);
    expect(await (await fetch(`http://127.0.0.1:${port}/`)).json()).toEqual({
      protocol: "http",
      hostHeader: "host",
      fromEnvFile: "yes",
      chosenTwice: "environment",
      sizeLimit: "10M",
    });
  });

  it("warns when others can reach it without a password", async () => {
    const open = await start(
      {
        PORT: "0",
        HOST: "0.0.0.0",
      },
      /Listening/,
    );

    expect(open.printed()).toContain("Anyone who can reach 0.0.0.0:0 can use the app and its secrets");
    open.child.kill("SIGKILL");

    const locked = await start(
      {
        PORT: "0",
        HOST: "0.0.0.0",
        APP_PASSWORD: "secret",
      },
      /Listening/,
    );

    expect(locked.printed()).not.toContain("Anyone who can reach");
  });

  it("finishes the requests under way before it stops", async () => {
    const port = await freePort();
    const { child, exited } = await start({ PORT: String(port) }, /Listening/);
    const response = await fetch(`http://127.0.0.1:${port}/slow`);

    child.kill("SIGTERM");
    expect(await response.text()).toBe("started,finished");
    expect(await exited).toBe(0);
  });

  it("cuts off requests that take longer than SHUTDOWN_TIMEOUT", async () => {
    const port = await freePort();
    const { child, exited } = await start(
      {
        PORT: String(port),
        SHUTDOWN_TIMEOUT: "0.05",
      },
      /Listening/,
    );
    const response = await fetch(`http://127.0.0.1:${port}/slow`);

    child.kill("SIGTERM");
    await expect(response.text()).rejects.toThrow();
    expect(await exited).toBe(0);
  });

  it("hands over to adapter-node's own server when ORIGIN is set", async () => {
    writeFileSync(path.join(folder, "build/index.js"), 'console.log("adapter-node", process.env.PORT);');
    await start({ ORIGIN: "https://app.example" }, /adapter-node 3000/);
  });
});
