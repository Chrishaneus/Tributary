import type { Workflow } from "#lib/common/types";
import type { RunSummary } from "#lib/server/engine/types.ts";
import {
  handleMcpMessage,
  resultText,
  workflowTools,
} from "#lib/server/mcp/server.ts";
import type { McpServerDependencies } from "#lib/server/mcp/types.ts";
import {
  describe,
  expect,
  it,
} from "vitest";

const workflow = (
  id: string,
  name: string,
  enabled = true,
  description = "",
): Workflow => ({
  id,
  name,
  description,
  nodes: [],
  edges: [],
  ...(enabled === undefined ? {} : { mcp: { enabled } }),
});

const workflows = [
  workflow("b", "Summarize text", true, "Summarizes text."),
  workflow("a", "Summarize text!", true),
  workflow("c", "Private", false),
  { ...workflow("d", "Never offered"), mcp: undefined },
];

const runs: {
  id: string;
  input: string;
}[] = [];
const dependencies: McpServerDependencies = {
  listWorkflows: async () => workflows,
  run: async (
    workflow: Workflow,
    input: string,
  ): Promise<RunSummary> => {
    runs.push({
      id: workflow.id,
      input,
    });
    return workflow.id === "a"
      ? { ok: false, results: {}, error: "Claude was busy" }
      : { ok: true, results: { Summary: `summary of ${input}` } };
  },
  lastRun: async (workflowId) =>
    workflowId === "b"
      ? {
          id: "r1",
          workflowId: "b",
          workflowName: "Summarize text",
          trigger: "mcp",
          startedAt: "2026-12-20T10:00:00.000Z",
          finishedAt: "2026-12-20T10:00:05.000Z",
          input: "a long text",
          ok: true,
          outputs: { Summary: "a summary" },
          nodes: {},
        }
      : null,
};

const signal = new AbortController().signal;
const call = (
  method: string,
  params?: Record<string, unknown>,
) =>
  handleMcpMessage(
    {
      jsonrpc: "2.0",
      id: 1,
      method,
      ...(params ? { params } : {}),
    },
    dependencies,
    signal,
  );

describe("MCP server", () => {
  it("names offered workflows as tools, uniquely", () => {
    expect(workflowTools(workflows).map((tool) => [tool.name, tool.workflow.id])).toEqual([
      ["summarize_text", "b"],
      ["summarize_text_2", "a"],
    ]);
  });

  it("agrees on a protocol version it speaks", async () => {
    expect(await call("initialize", { protocolVersion: "2025-03-26" })).toMatchObject({
      result: { protocolVersion: "2025-03-26", capabilities: { tools: {} }, serverInfo: { name: "tributary" } },
    });
    expect(await call("initialize", { protocolVersion: "1999-01-01" })).toMatchObject({
      result: { protocolVersion: "2025-06-18" },
    });
  });

  it("lists the offered workflows only", async () => {
    const answer = (await call("tools/list")) as {
      result: {
        tools: {
          name: string;
          description: string;
        }[];
      };
    };
    expect(answer.result.tools.map((tool) => [tool.name, tool.description])).toEqual([
      ["summarize_text", "Summarizes text."],
      ["summarize_text_2", 'Runs the workflow "Summarize text!".'],
    ]);
  });

  it("runs a workflow with the input and returns its result, or the failure as an error result", async () => {
    runs.length = 0;
    expect(
      await call("tools/call", {
        name: "summarize_text",
        arguments: { input: "hi" },
      }),
    ).toEqual({
      jsonrpc: "2.0",
      id: 1,
      result: { content: [{ type: "text", text: "summary of hi" }], isError: false },
    });
    expect(
      await call("tools/call", {
        name: "summarize_text_2",
        arguments: {},
      }),
    ).toMatchObject({
      result: { content: [{ type: "text", text: "The workflow failed: Claude was busy" }], isError: true },
    });
    expect(runs).toEqual([
      { id: "b", input: "hi" },
      { id: "a", input: "" },
    ]);
  });

  it("refuses workflows that aren't offered, unknown methods and bad messages", async () => {
    expect(await call("tools/call", { name: "private" })).toMatchObject({ error: { code: -32602 } });
    expect(await call("completion/complete")).toMatchObject({ error: { code: -32601 } });
    expect(await handleMcpMessage([{}], dependencies, signal)).toMatchObject({ error: { code: -32600 } });
    // Notifications get no answer.
    expect(
      await handleMcpMessage(
        {
          jsonrpc: "2.0",
          method: "notifications/initialized",
        },
        dependencies,
        signal,
      ),
    ).toBeNull();
  });

  it("labels several results", () => {
    expect(
      resultText({
        ok: true,
        results: { A: "1", B: "2" },
      }),
    ).toBe("## A\n\n1\n\n## B\n\n2");
  });

  it("offers each offered workflow as a resource with its last run", async () => {
    expect(await call("initialize", {})).toMatchObject({ result: { capabilities: { resources: {}, prompts: {} } } });
    const list = (await call("resources/list")) as {
      result: {
        resources: {
          uri: string;
          title: string;
        }[];
      };
    };

    expect(list.result.resources.map((resource) => [resource.uri, resource.title])).toEqual([
      ["tributary://workflows/summarize_text", "Summarize text"],
      ["tributary://workflows/summarize_text_2", "Summarize text!"],
    ]);

    const read = (await call("resources/read", { uri: "tributary://workflows/summarize_text" })) as {
      result: {
        contents: {
          text: string;
          mimeType: string;
        }[];
      };
    };

    expect(read.result.contents[0].mimeType).toBe("text/markdown");
    expect(read.result.contents[0].text).toBe(
      [
        "# Summarize text",
        "",
        "Summarizes text.",
        "",
        "Run it with the tool `summarize_text`, whose `input` is the text the workflow starts with.",
        "",
        "## Last run",
        "",
        "Finished at 2026-12-20T10:00:05.000Z (started from mcp).",
        "",
        "Input:",
        "",
        "a long text",
        "",
        "### Summary",
        "",
        "a summary",
      ].join("\n"),
    );

    const never = (await call("resources/read", { uri: "tributary://workflows/summarize_text_2" })) as {
      result: { contents: { text: string }[] };
    };

    expect(never.result.contents[0].text).toMatch(/It hasn't run yet\.$/);

    // Workflows that aren't offered aren't resources.
    expect(await call("resources/read", { uri: "tributary://workflows/private" })).toMatchObject({
      error: { code: -32002 },
    });
    expect(await call("resources/templates/list")).toMatchObject({ result: { resourceTemplates: [] } });
  });

  it("offers each offered workflow as a prompt that asks to run it", async () => {
    const list = (await call("prompts/list")) as {
      result: {
        prompts: {
          name: string;
          arguments: unknown[];
        }[];
      };
    };

    expect(list.result.prompts.map((prompt) => prompt.name)).toEqual(["summarize_text", "summarize_text_2"]);
    expect(list.result.prompts[0].arguments).toEqual([
      { name: "input", description: "The text the workflow starts with.", required: false },
    ]);
    expect(
      await call("prompts/get", {
        name: "summarize_text",
        arguments: { input: "my notes" },
      }),
    ).toMatchObject({
      result: {
        messages: [
          {
            role: "user",
            content: {
              type: "text",
              text: 'Run the Tributary workflow "Summarize text" with the tool `summarize_text` and this input:\n\nmy notes\n\nThen show me its result.',
            },
          },
        ],
      },
    });

    expect(await call("prompts/get", { name: "nope" })).toMatchObject({ error: { code: -32602 } });
  });
});

describe("building workflows over MCP", () => {
  const created: unknown[] = [];
  const withBuilder: McpServerDependencies = {
    ...dependencies,
    builder: {
      format: () => "# Tributary workflow format",
      create: async (raw) => {
        created.push(raw);
        return (raw as { name?: string }).name === "Good"
          ? { ok: true, workflow: { ...workflow("wf-new", "Good"), mcp: undefined } }
          : { ok: false, problems: ["Add a trigger node to start the workflow."] };
      },
    },
  };

  const callWith = (
    method: string,
    params?: Record<string, unknown>,
  ) =>
    handleMcpMessage(
      {
        jsonrpc: "2.0",
        id: 1,
        method,
        ...(params ? { params } : {}),
      },
      withBuilder,
      signal,
    );

  it("offers the format and create tools before the workflows", async () => {
    const answer = (await callWith("tools/list")) as { result: { tools: { name: string }[] } };

    expect(answer.result.tools.map((tool) => tool.name).slice(0, 2)).toEqual([
      "get_workflow_format",
      "create_workflow",
    ]);
    const without = (await call("tools/list")) as { result: { tools: { name: string }[] } };

    expect(without.result.tools.map((tool) => tool.name)).not.toContain("create_workflow");
  });

  it("returns the format, saves a good workflow, and returns the problems of a broken one", async () => {
    expect(
      await callWith("tools/call", {
        name: "get_workflow_format",
        arguments: {},
      }),
    ).toMatchObject({
      result: { content: [{ type: "text", text: "# Tributary workflow format" }] },
    });
    expect(
      await callWith("tools/call", {
        name: "create_workflow",
        arguments: { workflow: { name: "Good" } },
      }),
    ).toMatchObject({
      result: { content: [{ text: expect.stringContaining('Saved the workflow "Good" (wf-new)') }], isError: false },
    });
    expect(
      await callWith("tools/call", {
        name: "create_workflow",
        arguments: { workflow: { name: "Bad" } },
      }),
    ).toMatchObject({
      result: { content: [{ text: expect.stringContaining("- Add a trigger node") }], isError: true },
    });
  });

  it("keeps a workflow named like a builder tool from taking its name", () => {
    expect(workflowTools([workflow("x", "create workflow")]).map((tool) => tool.name)).not.toContain("create_workflow");
  });
});
