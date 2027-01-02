// The network rules for Postgres servers, with the real client (database.test.ts has a fake one).
import { NODE_DEFAULTS } from "#lib/common/constants";
import { runQuery } from "#lib/server/nodes/database/database.ts";
import { createServer, type AddressInfo } from "node:net";
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
} from "vitest";

/** What Postgres answers to a sign-in without a password: signed in, and ready for a query. */
const READY = Buffer.from([..."R\0\0\0\x08\0\0\0\0Z\0\0\0\x05I"].map((character) => character.charCodeAt(0)));

/** Counts connections and closes them. */
let connections = 0;
const server = createServer((socket) => {
  connections++;
  socket.destroy();
});

let port = 0;

beforeAll(async () => {
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  port = (server.address() as AddressInfo).port;
});

afterAll(() => server.close());
afterEach(() => {
  connections = 0;
  delete process.env.SECRET_DATABASE_URL;
});

const query = (
  url: string,
  {
    blockPrivate = false,
    allowedHosts = [] as string[],
  } = {},
) => {
  process.env.SECRET_DATABASE_URL = url;

  return runQuery({
    config: {
      ...NODE_DEFAULTS.database.config,
      engine: "postgres",
      connectionSecret: "DATABASE_URL",
      query: "SELECT 1",
    },
    params: [],
    signal: new AbortController().signal,
    policy: { blockPrivate, allowedHosts },
  });
};

describe("Database node's connection to Postgres", () => {
  it("goes to a server the rules allow", async () => {
    await expect(query(`postgres://app:pw@localhost:${port}/shop`)).rejects.toThrow(/The database answered/);
    expect(connections).toBe(1);
  });

  it("never goes to cloud metadata addresses", async () => {
    await expect(query("postgres://app:pw@169.254.169.254:5432/shop")).rejects.toThrow(/link-local/);
  });

  it("checks the address that the server's name stands for", async () => {
    await expect(query(`postgres://app:pw@localhost:${port}/shop`, { blockPrivate: true })).rejects.toThrow(
      /private or local/,
    );
    expect(connections).toBe(0);
  });

  it("checks the server that the URL's parameters name instead", async () => {
    await expect(
      query(`postgres://app:pw@db.example.com/shop?host=127.0.0.1&port=${port}`, { blockPrivate: true }),
    ).rejects.toThrow(/private or local/);
    await expect(
      query("postgres://app:pw@db.example.com/shop?host=other.test", { allowedHosts: ["example.com"] }),
    ).rejects.toThrow(/HTTP_ALLOWED_HOSTS/);
    expect(connections).toBe(0);
  });

  it("treats a Unix socket as an address of this computer", async () => {
    await expect(query("postgres:///shop?host=/var/run/postgresql", { blockPrivate: true })).rejects.toThrow(
      /private or local/,
    );
  });
});

it("fails only its own step when the connection drops during a query", async () => {
  // Signs the client in, then hangs up at its first query.
  const dropping = createServer((socket) => {
    socket.on("error", () => {});
    socket.once("data", () => {
      socket.write(READY);
      socket.once("data", () => socket.destroy());
    });
  });

  await new Promise<void>((resolve) => dropping.listen(0, "127.0.0.1", resolve));

  try {
    const { port: droppingPort } = dropping.address() as AddressInfo;

    // An "error" event without a listener would fail the test run as an uncaught exception.
    await expect(query(`postgres://user:password@127.0.0.1:${droppingPort}/shop`)).rejects.toThrow(
      /The database answered: Connection terminated/,
    );
  } finally {
    dropping.close();
  }
});
