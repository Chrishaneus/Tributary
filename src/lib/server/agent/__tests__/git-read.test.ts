import { afterEach, describe, expect, it, vi } from "vitest";
import { NODE_DEFAULTS } from "#lib/common/constants/node-catalog.ts";
import type { AgentConfig } from "#lib/common/types.ts";
import { toolsFor } from "#lib/server/agent/tools.ts";
import type { AgentTool } from "#lib/server/agent/types.ts";

const policy = { blockPrivate: false, allowedHosts: [] };

async function gitRead(patch: Partial<AgentConfig>) {
  const config = { ...NODE_DEFAULTS.agent.config, httpTool: false, gitTool: true, ...patch };
  const [tool] = await toolsFor(config, policy);

  return { tool, context: { signal: new AbortController().signal, policy, config } };
}

const enumOf = (
  tool: AgentTool,
  field: string,
) => (tool.definition.input_schema.properties as Record<string, { enum?: string[] }>)[field].enum;

afterEach(() => {
  vi.restoreAllMocks();
  delete process.env.SECRET_PHAB;
  delete process.env.SECRET_GH;
});

describe("the Agent's git_read tool", () => {
  it("offers Phabricator only when the Agent names a server", async () => {
    const { tool: plain } = await gitRead({});

    expect(enumOf(plain, "provider")).toEqual(["github", "gitlab"]);
    expect(plain.definition.description).not.toMatch(/Phabricator/);

    const { tool } = await gitRead({ phabricatorUrl: "https://phab.example.com" });

    expect(enumOf(tool, "provider")).toEqual(["github", "gitlab", "phabricator"]);
    expect(tool.definition.description).toMatch(/Phabricator revision/);
    expect(
      tool.check({
        provider: "phabricator",
        action: "list-issues",
      }),
    ).toMatchObject({ ok: true });
  });

  it("checks the input for each provider", async () => {
    const { tool: plain } = await gitRead({});

    expect(
      plain.check({
        provider: "phabricator",
        action: "list-issues",
      }),
    ).toMatchObject({ ok: false });
    expect(plain.check({ action: "list-issues" })).toEqual({
      ok: false,
      error: '"repo" is required.',
    });

    const { tool } = await gitRead({ phabricatorUrl: "https://phab.example.com" });

    expect(
      tool.check({
        provider: "phabricator",
        action: "get-file",
        path: "a",
      }),
    ).toEqual({
      ok: false,
      error: "get-file isn't available for Phabricator.",
    });
  });

  it("reads a revision from the configured server with the Phabricator token", async () => {
    process.env.SECRET_PHAB = "api-phab";
    process.env.SECRET_GH = "ghp_x";
    const api = vi.spyOn(globalThis, "fetch").mockImplementation(async () =>
      Response.json({
        result: { data: [] },
        error_code: null,
      }),
    );
    const { tool, context } = await gitRead({
      phabricatorUrl: "https://phab.example.com/",
      phabricatorTokenSecret: "PHAB",
      gitTokenSecret: "GH",
    });

    // The model can't point the tool at another server: repo is ignored for Phabricator.
    await expect(
      tool.run(
        {
          provider: "phabricator",
          action: "get-pr",
          number: "D34",
          repo: "https://evil.example",
        },
        context,
      ),
    ).rejects.toThrow(/no revision D34/);
    expect(String(api.mock.calls[0][0])).toBe("https://phab.example.com/api/differential.revision.search");

    const params = JSON.parse(new URLSearchParams(api.mock.calls[0][1]!.body as string).get("params")!);

    expect(params).toEqual({
      constraints: { ids: [34] },
      __conduit__: { token: "api-phab" },
    });
  });
});
