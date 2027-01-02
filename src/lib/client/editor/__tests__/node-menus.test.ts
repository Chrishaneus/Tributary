import {
  describe,
  expect,
  it,
  vi,
} from "vitest";
import type { NodeMenuContext, MenuEntry } from "#lib/client/editor/menu";
import { curlCommand } from "#lib/client/editor/menu/nodes/http.ts";
import {
  commonEntries,
  NODE_MENUS,
  ownEntries,
} from "#lib/client/editor/menu/nodes";
import { repositoryUrl } from "#lib/client/editor/menu/nodes/web.ts";
import { makeNode } from "#lib/client/nodes";
import { NODE_META, NODE_DEFAULTS } from "#lib/common/constants";
import type { NodeKind } from "#lib/common/types";

/** A fake context for a node of `kind`, recording what the items ask for. */
function fakeContext(
  kind: NodeKind,
  config: object = {},
) {
  const node = makeNode(kind, {
    x: 0,
    y: 0,
  });

  node.data = { ...node.data, config: { ...node.data.config, ...config } } as typeof node.data;
  const context: NodeMenuContext = {
    node,
    config: node.data.config,
    updateConfig: vi.fn(),
    swapOutputs: vi.fn(),
    openSettings: vi.fn(),
    copyText: vi.fn(async () => {}),
    openUrl: vi.fn(),
    flash: vi.fn(),
    confirm: vi.fn(() => true),
    sendTestMessage: vi.fn(async () => "Sent."),
    run: vi.fn(),
    openWorkflow: vi.fn(),
    models: [{ id: "claude-opus-5-5", label: "Claude Opus 5.5" }],
    defaultModelLabel: "Workflow default (Claude Opus 5.5)",
    savedWorkflows: [{ id: "wf-1", name: "Weekly report" }],
  };

  return context;
}

/** Finds an entry by label. Inside a submenu first, so "Effort" finds the radio group, not its submenu. */
function find(
  entries: MenuEntry[],
  label: string,
): MenuEntry | undefined {
  for (const entry of entries) {
    if (entry.type === "submenu") {
      const inner = find(entry.entries, label);
      if (inner) {
        return inner;
      }
    }

    if (
      "label" in entry &&
      entry.label === label &&
      entry.type !== "heading"
    ) {
      return entry;
    }
  }

  return undefined;
}

describe("node menus", () => {
  it("only lists real node kinds", () => {
    for (const kind of Object.keys(NODE_MENUS)) {
      expect(NODE_META).toHaveProperty(kind);
    }
  });

  it("gives every kind in the table at least one item, and other kinds none", () => {
    for (const kind of Object.keys(NODE_DEFAULTS) as NodeKind[]) {
      const entries = ownEntries(fakeContext(kind));
      expect(entries.length > 0, kind).toBe(kind in NODE_MENUS);
    }
  });

  it("changes a Claude node's effort and switches web search on", () => {
    const context = fakeContext("claude");
    const effort = find(ownEntries(context), "Effort");

    expect(effort).toMatchObject({
      type: "radio",
      value: "medium",
    });
    if (effort?.type === "radio") {
      effort.set("high");
    }

    const search = find(ownEntries(context), "Web search");
    if (search?.type === "checkbox") {
      search.toggle(true);
    }

    expect(context.updateConfig).toHaveBeenCalledWith({ effort: "high" });
    expect(context.updateConfig).toHaveBeenCalledWith({ webSearch: true });
  });

  it("offers the workflow default first, marked when the node follows it", () => {
    const model = find(ownEntries(fakeContext("classify")), "Model");

    expect(model?.type === "radio" && model.value).toBe("");
    expect(model?.type === "radio" && model.options[0]).toEqual({
      value: "",
      label: "Workflow default (Claude Opus 5.5)",
    });
  });

  it("offers the node's own model when it isn't in the list", () => {
    const model = find(ownEntries(fakeContext("claude", { model: "claude-custom" })), "Model");
    expect(model?.type === "radio" && model.options.map((option) => option.value)).toEqual([
      "",
      "claude-opus-5-5",
      "claude-custom",
    ]);
  });

  it("switches an Agent's tools", () => {
    const context = fakeContext("agent", { gitTool: false });
    const git = find(ownEntries(context), "Read GitHub, GitLab and Phabricator");

    expect(git).toMatchObject({
      type: "checkbox",
      checked: false,
    });
    if (git?.type === "checkbox") {
      git.toggle(true);
    }

    expect(context.updateConfig).toHaveBeenCalledWith({ gitTool: true });
  });

  it("swaps an If node's branches and opens a Switch's cases", () => {
    const ifContext = fakeContext("condition");
    const swap = find(ownEntries(ifContext), "Swap true and false");
    if (swap?.type === "action") {
      swap.run();
    }

    expect(ifContext.swapOutputs).toHaveBeenCalledWith("true", "false");

    const switchContext = fakeContext("switch");
    const edit = find(ownEntries(switchContext), "Edit cases");
    if (edit?.type === "action") {
      edit.run();
    }

    expect(switchContext.openSettings).toHaveBeenCalledWith("cases");
  });

  it("opens web addresses only when they're complete", () => {
    const ready = fakeContext("http", { url: "https://example.com/api" });
    const open = find(ownEntries(ready), "Open URL");

    expect(open).toMatchObject({ disabled: false });
    if (open?.type === "action") {
      open.run();
    }

    expect(ready.openUrl).toHaveBeenCalledWith("https://example.com/api");

    expect(find(ownEntries(fakeContext("http", { url: "https://{{secret.HOST}}/x" })), "Open URL")).toMatchObject({
      disabled: expect.stringContaining("placeholders"),
    });
    expect(find(ownEntries(fakeContext("rss", { url: "" })), "Open feed")).toMatchObject({
      disabled: expect.any(String),
    });
  });

  it("opens the called workflow, or explains that one has to be picked", () => {
    const context = fakeContext("call", { workflowId: "wf-1" });
    const open = find(ownEntries(context), 'Open "Weekly report"');
    if (open?.type === "action") {
      open.run();
    }

    expect(context.openWorkflow).toHaveBeenCalledWith("wf-1");
    expect(find(ownEntries(fakeContext("call", { workflowId: "" })), "Open the called workflow")).toMatchObject({
      disabled: "Pick a saved workflow first",
    });
  });

  it("copies the last output and the node id", async () => {
    const context = { ...fakeContext("template"), lastOutput: "hello" };
    const [output, id] = commonEntries(context);
    if (output.type === "action") {
      await output.run();
    }

    if (id.type === "action") {
      await id.run();
    }

    expect(context.copyText).toHaveBeenCalledWith("hello", "the output");
    expect(context.copyText).toHaveBeenCalledWith(context.node.id, `the id ${context.node.id}`);
    expect(commonEntries(fakeContext("template"))[0]).toMatchObject({ disabled: "It hasn't run yet" });
  });
});

describe("curlCommand", () => {
  it("writes the method, headers, body and URL, quoted for the shell", () => {
    const command = curlCommand({
      ...NODE_DEFAULTS.http.config,
      method: "POST",
      url: "https://example.com/items",
      headers: '{"Authorization": "Bearer {{secret.API_TOKEN}}"}',
      body: `{"name": "it's"}`,
    });
    expect(command).toBe(
      `curl -X POST -H 'Authorization: Bearer {{secret.API_TOKEN}}' --data-raw '{"name": "it'\\''s"}' 'https://example.com/items'`,
    );
  });

  it("leaves out headers that aren't valid JSON, and the body of a GET", () => {
    const command = curlCommand({
      ...NODE_DEFAULTS.http.config,
      url: "https://x.test",
      headers: "{oops",
      body: "b",
    });
    expect(command).toBe("curl 'https://x.test'");
  });
});

describe("repositoryUrl", () => {
  const git = NODE_DEFAULTS.git.config;

  it("points at GitHub, GitLab, or the node's own GitLab server", () => {
    expect(
      repositoryUrl({
        ...git,
        provider: "github",
        repo: "owner/name",
      }),
    ).toBe("https://github.com/owner/name");
    expect(
      repositoryUrl({
        ...git,
        provider: "gitlab",
        repo: "g/p",
        baseUrl: "",
      }),
    ).toBe("https://gitlab.com/g/p");
    expect(
      repositoryUrl({
        ...git,
        provider: "gitlab",
        repo: "g/p",
        baseUrl: "https://git.example.com/",
      }),
    ).toBe("https://git.example.com/g/p");
    expect(
      repositoryUrl({
        ...git,
        repo: "",
      }),
    ).toBe("");

    // Self-hosted GitLab's API URL points at /api/v4; the web pages don't.
    expect(
      repositoryUrl({
        ...git,
        provider: "gitlab",
        repo: "g/p",
        baseUrl: "https://git.example.com/api/v4",
      }),
    ).toBe("https://git.example.com/g/p");
  });

  it("opens the task or revision on Phabricator, or else the server", () => {
    const phabricator = {
      ...git,
      provider: "phabricator" as const,
      repo: "",
      baseUrl: "https://phab.example.com/api/",
    };

    expect(
      repositoryUrl({
        ...phabricator,
        action: "get-pr",
        number: "34",
      }),
    ).toBe("https://phab.example.com/D34");
    expect(
      repositoryUrl({
        ...phabricator,
        action: "comment",
        number: "t12",
      }),
    ).toBe("https://phab.example.com/T12");
    expect(
      repositoryUrl({
        ...phabricator,
        action: "list-issues",
        number: "",
      }),
    ).toBe("https://phab.example.com");
    expect(
      repositoryUrl({
        ...phabricator,
        baseUrl: "",
      }),
    ).toBe("");
  });

  it("sends a test message from messaging nodes after asking where it goes", async () => {
    const slack = fakeContext("slack", { webhookSecret: "SLACK_WEBHOOK_URL" });
    const send = find(ownEntries(slack), "Send a test message…");
    if (send?.type !== "action") {
      throw new Error("no test message item");
    }

    expect(send.disabled).toBe(false);
    await send.run();
    expect(slack.confirm).toHaveBeenCalledWith(expect.stringContaining("Slack webhook in SECRET_SLACK_WEBHOOK_URL"));
    expect(slack.sendTestMessage).toHaveBeenCalled();
    expect(slack.flash).toHaveBeenCalledWith("Sent.");

    // Saying no sends nothing.
    const teams = fakeContext("teams", { webhookSecret: "TEAMS" });

    vi.mocked(teams.confirm).mockReturnValue(false);

    const teamsSend = find(ownEntries(teams), "Send a test message…");
    if (teamsSend?.type !== "action") {
      throw new Error("no test message item");
    }

    await teamsSend.run();
    expect(teams.sendTestMessage).not.toHaveBeenCalled();

    expect(find(ownEntries(fakeContext("discord", { webhookSecret: "" })), "Send a test message…")).toMatchObject({
      disabled: "Enter the secret that holds the webhook URL first",
    });

    const email = (config: object) => find(ownEntries(fakeContext("email", config)), "Send a test message…");

    expect(
      email({
        smtpSecret: "SMTP",
        to: "{{input}}",
      }),
    ).toMatchObject({
      disabled: expect.stringContaining("placeholders"),
    });
    expect(
      email({
        smtpSecret: "",
        to: "a@b.example",
      }),
    ).toMatchObject({ disabled: expect.stringContaining("SMTP") });

    const ok = email({
      smtpSecret: "SMTP",
      to: "a@b.example",
    });

    expect(ok).toMatchObject({ disabled: false });

    const telegram = (config: object) => find(ownEntries(fakeContext("telegram", config)), "Send a test message…");

    expect(telegram({ chatId: "42" })).toMatchObject({ disabled: false });
    expect(
      telegram({
        chatId: "42",
        action: "updates",
      }),
    ).toMatchObject({
      disabled: "This node is set to read, not to send",
    });
  });
});
