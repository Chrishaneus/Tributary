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
