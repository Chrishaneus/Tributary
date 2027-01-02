import {
  describe,
  expect,
  it,
  vi,
} from "vitest";
import type { AgentConfig } from "#lib/common/types";
import { penetrationTest } from "#lib/server/presets/penetration-test.ts";
import { runPreset } from "#lib/testing/preset-runs.ts";

vi.mock("$app/env/private", () => ({
  CLAUDE_SIGN_IN: "api",
  MOCK_CLAUDE: true,
  NO_SCHEDULES: true,
  CHROMIUM_PATH: undefined,
  DEFAULT_CLAUDE_MODEL: "claude-opus-5-5",
}));

const runAgent = vi.hoisted(() =>
  vi.fn(async (_call: { config: AgentConfig; task: string }) => ({ text: "Looked.", meta: {} })),
);

vi.mock("#lib/server/agent", () => ({ runAgent }));

const scope = (patch: object = {}) =>
  JSON.stringify({
    targets: ["https://Staging.example.com", "http://127.0.0.1:3001/"],
    excludedPaths: ["/billing"],
    startsOn: "2020-01-01",
    endsOn: "2099-12-31",
    authorizedBy: "Ann",
    authorization: "Contract 12",
    environment: "staging",
    ...patch,
  });

const run = (
  input: string,
  approve?: (message: string) => boolean,
) => {
  runAgent.mockClear();
  return runPreset({
    preset: penetrationTest,
    input,
    githubUrl: "",
    approve,
  });
};

describe("Penetration test", () => {
  it("gives every agent the checked scope as limits, and the first one only GET", async () => {
    const { asked, error, outputs } = await run(scope());

    expect(error).toBeUndefined();
    expect(asked[0]).toContain("Authorized by: Ann\nWritten down in: Contract 12");
    expect(outputs["out-report"]).toBeTruthy();

    const configs = runAgent.mock.calls.map(([{ config }]) => config);

    expect(configs).toHaveLength(6);
    expect(configs[0].allowedMethods).toBe("GET");
    for (const config of configs) {
      expect(config).toMatchObject({
        allowedHosts: "staging.example.com\n127.0.0.1:3001",
        excludedPaths: "/billing",
        webSearch: false,
        webFetch: false,
        mcpServers: [],
      });
      expect(config.maxRequests).toBeGreaterThan(0);
      expect(config.requestsPerSecond).toBeGreaterThan(0);
    }
  });

  it.each([
    ["no scope", "shop.example.com", "Enter the scope as JSON"],
    ["no authorization", scope({ authorization: " " }), "where the authorization is written down"],
    ["a test window that has passed", scope({ endsOn: "2020-02-01" }), "only allowed from 2020-01-01 to 2020-02-01"],
    ["a test window that hasn't begun", scope({ startsOn: "2099-01-01" }), "only allowed from"],
    ["a date that isn't one", scope({ endsOn: "soon" }), "as dates"],
    ["no targets", scope({ targets: [] }), '"targets"'],
    ["a wildcard", scope({ targets: ["https://*.example.com"] }), "isn't an exact target"],
    ["a second host in the address", scope({ targets: ["https://a.example@b.example"] }), "isn't an exact target"],
    ["a line break in a target", scope({ targets: ["https://a.example\nb.example"] }), "isn't an exact target"],
    ["a wrong excluded path", scope({ excludedPaths: ["billing"] }), "start with /"],
  ])("sends nothing with %s", async (_what, input, message) => {
    const { asked, error } = await run(input);

    expect(error).toContain(message);
    expect(asked).toEqual([]);
    expect(runAgent).not.toHaveBeenCalled();
  });

  it("goes on with the other areas, the recheck and the report when a tester fails", async () => {
    runAgent.mockImplementation(async ({ task }) => {
      if (task.startsWith("Test access control")) {
        throw new Error("the model declined");
      }

      return { text: "Looked.", meta: {} };
    });

    const { error, outputs } = await run(scope());
    const recheck = runAgent.mock.calls.map(([{ task }]) => task).at(-1);

    runAgent.mockImplementation(async () => ({ text: "Looked.", meta: {} }));

    expect(error).toBeUndefined();
    expect(runAgent).toHaveBeenCalledTimes(6);
    expect(recheck).toContain('"Access control" failed: the model declined');
    expect(outputs["out-report"]).toBeTruthy();
  });

  it("sends nothing without authorization, and no tests without an approved plan", async () => {
    await run(scope(), () => false);
    expect(runAgent).not.toHaveBeenCalled();

    const { outputs } = await run(scope(), (message) => message.startsWith("Do you confirm"));

    expect(runAgent).toHaveBeenCalledTimes(1);
    expect(outputs["out-plan"]).toBeTruthy();
  });
});
