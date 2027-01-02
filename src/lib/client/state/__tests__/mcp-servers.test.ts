import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { api } from "#lib/client/api/endpoints.ts";
import {
  loadMcpServers,
  mcpServers,
  mcpServersChanged,
} from "#lib/client/state/mcp-servers.svelte.ts";

const answer = (...names: string[]) => ({
  file: "mcp.json",
  serving: true,
  servers: names.map((name) => ({ name, type: "stdio" as const })),
});

const names = () => mcpServers.list?.map((server) => server.name);

/** Waits for the answers under way to arrive. */
const settle = () => vi.advanceTimersByTimeAsync(0);

const list = vi.spyOn(api, "listMcpServers");
let clock = Date.now();

beforeEach(() => {
  vi.useFakeTimers();
  // Past the time an earlier test's list stays fresh.
  vi.setSystemTime((clock += 3_600_000));
  list.mockReset();
});
afterEach(() => void vi.useRealTimers());

describe("the MCP server list", () => {
  it("is read once for everything that asks, and again after half a minute", async () => {
    list.mockResolvedValue(answer("a"));
    await Promise.all([loadMcpServers(), loadMcpServers()]);
    await loadMcpServers();
    expect(list).toHaveBeenCalledTimes(1);
    expect(names()).toEqual(["a"]);

    vi.advanceTimersByTime(31_000);
    await loadMcpServers();
    expect(list).toHaveBeenCalledTimes(2);
  });

  it("is read again after a change, ignoring an answer from before it", async () => {
    let answerLate: (value: ReturnType<typeof answer>) => void = () => {};

    list.mockReturnValueOnce(new Promise((resolve) => (answerLate = resolve)));
    const early = loadMcpServers();

    list.mockResolvedValueOnce(answer("new"));
    mcpServersChanged();
    await settle();
    answerLate(answer("old"));
    await early;
    expect(names()).toEqual(["new"]);
  });

  it("says why it couldn't be read, and tries again the next time", async () => {
    list.mockRejectedValueOnce(new Error("offline"));
    mcpServersChanged();
    await settle();
    expect(mcpServers).toMatchObject({
      list: [],
      error: "offline",
      serving: null,
    });

    list.mockResolvedValueOnce(answer("back"));
    await loadMcpServers();
    expect(mcpServers).toMatchObject({
      error: "",
      serving: true,
    });
    expect(names()).toEqual(["back"]);
  });
});
