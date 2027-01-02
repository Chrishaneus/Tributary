import {
  describe,
  expect,
  it,
} from "vitest";
import {
  edge,
  node,
  makeWorkflow,
} from "#lib/testing/workflow-builders.ts";
import { hasErrors, validateWorkflow } from "#lib/common/validation/validate-workflow.ts";

const messages = (
  workflow: ReturnType<typeof makeWorkflow>,
  nodeId?: string,
) =>
  validateWorkflow(workflow)
    .filter((issue) => nodeId === undefined || issue.nodeId === nodeId)
    .map((issue) => `${issue.severity}: ${issue.message}`);

describe("validateWorkflow", () => {
  it("accepts a well-formed workflow", () => {
    const workflow = makeWorkflow(
      [node("t", "trigger"), node("c", "claude"), node("o", "output")],
      [edge("t", "c"), edge("c", "o")],
    );
    expect(validateWorkflow(workflow)).toEqual([]);
  });

  it("reports an empty workflow", () => {
    expect(hasErrors(validateWorkflow(makeWorkflow([], [])))).toBe(true);
  });

  it("reports loops", () => {
    const workflow = makeWorkflow(
      [node("t", "trigger"), node("a", "template"), node("b", "template")],
      [edge("t", "a"), edge("a", "b"), edge("b", "a")],
    );
    expect(messages(workflow).join()).toMatch(/loop/);
  });

  it("warns about nodes with nothing connected, and errors for outputs and If nodes", () => {
    const workflow = makeWorkflow(
      [node("t", "trigger"), node("tpl", "template"), node("o", "output"), node("if", "condition", { value: "x" })],
      [],
    );

    expect(messages(workflow, "tpl")).toEqual([expect.stringMatching(/^warning: Nothing is connected/)]);
    expect(messages(workflow, "o")).toEqual([expect.stringMatching(/^error: Nothing is connected/)]);
    expect(messages(workflow, "if")[0]).toMatch(/^error: Nothing is connected/);
  });

  it("checks {{node.<id>}} references", () => {
    const workflow = makeWorkflow(
      [
        node("t", "trigger"),
        node("a", "template", { template: "{{node.missing}}" }),
        node("b", "template", { template: "{{node.c}}" }),
        node("c", "output"),
      ],
      [edge("t", "a"), edge("a", "b"), edge("b", "c")],
    );

    expect(messages(workflow, "a")).toEqual(["error: {{node.missing}} refers to a node that doesn't exist."]);
    expect(messages(workflow, "b")).toEqual(["error: {{node.c}} refers to a node that doesn't run before this one."]);
  });

  it("checks Claude settings", () => {
    const workflow = makeWorkflow(
      [
        node("t", "trigger"),
        node("c", "claude", {
          prompt: " ",
          model: "",
          maxTokens: 0,
        }),
      ],
      [edge("t", "c")],
    );
    // An empty model is the workflow's default, so it's fine.
    expect(messages(workflow, "c")).toEqual([
      "error: The prompt is empty.",
      "error: Max tokens must be a whole number from 1 to 128,000.",
    ]);
  });

  it("checks HTTP URLs and headers", () => {
    const workflow = makeWorkflow(
      [
        node("t", "trigger"),
        node("bad", "http", {
          url: "ftp://x",
          headers: "[1]",
        }),
        node("ok", "http", {
          url: "{{input}}",
          headers: '{"A": "{{input}}"}',
        }),
      ],
      [edge("t", "bad"), edge("t", "ok")],
    );

    expect(messages(workflow, "bad")).toEqual([
      "error: The URL must start with http:// or https://.",
      'error: Headers must be a JSON object, for example {"Accept": "application/json"}.',
    ]);
    expect(messages(workflow, "ok")).toEqual([]);
  });

  it("checks If nodes", () => {
    const workflow = makeWorkflow(
      [
        node("t", "trigger"),
        node("if", "condition", {
          mode: "regex",
          value: "(",
        }),
      ],
      [edge("t", "if")],
    );
    expect(messages(workflow, "if")).toEqual([
      "error: The regular expression is not valid.",
      "warning: Neither branch is connected.",
    ]);
  });

  it("warns when there is no trigger", () => {
    expect(messages(makeWorkflow([node("tpl", "template", { template: "x" })], [])).join()).toMatch(/no trigger/);
  });
});

describe("Git node placeholders", () => {
  it.each(["sourceBranch", "targetBranch", "diff", "testPlan"])("checks the ones in %s", (field) => {
    const workflow = makeWorkflow(
      [
        node("t", "trigger"),
        node("g", "git", {
          repo: "a/b",
          [field]: "{{node.missing}}",
        }),
      ],
      [edge("t", "g")],
    );
    expect(messages(workflow, "g")).toContain("error: {{node.missing}} refers to a node that doesn't exist.");
  });
});

describe("presets", async () => {
  const { PRESETS } = await import("#lib/server/presets/index.ts");
  it.each(PRESETS.map((preset) => [preset.name, preset] as const))("%s has no problems", (_name, preset) => {
    expect(validateWorkflow(preset)).toEqual([]);
  });
});

describe("JSON output checks", () => {
  it("requires a valid object schema when a Claude node outputs JSON", () => {
    const check = (jsonSchema: string) =>
      messages(
        makeWorkflow(
          [
            node("t", "trigger"),
            node("c", "claude", {
              outputFormat: "json",
              jsonSchema,
            }),
          ],
          [edge("t", "c")],
        ),
        "c",
      );

    expect(check("")).toEqual(["error: JSON output needs a JSON schema."]);
    expect(check("{nope")).toEqual(["error: The JSON schema is not valid JSON."]);
    expect(check('{"type":"string"}')[0]).toMatch(/top level must be/);
    expect(check('{"type":"object"}')).toEqual([]);
  });

  it("requires a field name for JSON field conditions", () => {
    const workflow = makeWorkflow(
      [
        node("t", "trigger"),
        node("if", "condition", {
          mode: "field",
          value: "x",
        }),
        node("o", "output"),
      ],
      [edge("t", "if"), edge("if", "o", "true")],
    );
    expect(messages(workflow, "if")).toEqual(["error: Enter the JSON field to compare, for example urgency."]);
  });
});

it("checks retry and timeout settings", () => {
  const workflow = makeWorkflow(
    [
      node("t", "trigger"),
      node("h", "http", {
        url: "https://x.test",
        retries: 9,
        timeoutSeconds: -1,
      }),
    ],
    [edge("t", "h")],
  );
  expect(messages(workflow, "h")).toEqual([
    "error: Retries must be a whole number from 0 to 5.",
    "error: Timeout must be from 0 to 3600 seconds.",
  ]);
});

it("warns when {{item}} and per-item mode don't go together", () => {
  const workflow = makeWorkflow(
    [
      node("t", "trigger"),
      node("a", "template", {
        forEach: true,
        template: "same",
      }),
      node("b", "template", { template: "{{item}}" }),
    ],
    [edge("t", "a"), edge("t", "b")],
  );

  expect(messages(workflow, "a")).toEqual([expect.stringMatching(/^warning: Runs once per item but never uses/)]);
  expect(messages(workflow, "b")).toEqual([
    expect.stringMatching(/^warning: \{\{item\}\} and \{\{index\}\} are only filled in/),
  ]);
});

it("only allows secrets in HTTP request nodes", () => {
  const workflow = makeWorkflow(
    [
      node("t", "trigger"),
      node("c", "claude", { prompt: "key {{secret.X}}" }),
      node("h", "http", { url: "https://x.test/{{secret.X}}" }),
    ],
    [edge("t", "c"), edge("t", "h")],
  );

  expect(messages(workflow, "c")).toEqual(["error: {{secret.…}} only works in HTTP request nodes."]);
  expect(messages(workflow, "h")).toEqual([]);
});

it("checks Git node settings", () => {
  const workflow = makeWorkflow(
    [
      node("t", "trigger"),
      node("g", "git", {
        repo: "",
        action: "comment",
        tokenSecret: "",
      }),
    ],
    [edge("t", "g")],
  );
  expect(messages(workflow, "g")).toEqual([
    "error: Enter the repository as owner/name.",
    "error: Enter the issue number.",
    "error: Enter the comment.",
    "error: Changing things on the server needs a token secret.",
  ]);
});

it("checks the Git node's pull request actions", () => {
  const check = (config: Record<string, unknown>) =>
    messages(
      makeWorkflow(
        [
          node("t", "trigger"),
          node("g", "git", {
            repo: "o/r",
            ...config,
          }),
        ],
        [edge("t", "g")],
      ),
      "g",
    );

  expect(check({ action: "create-pr" })).toEqual([
    "error: Enter the branch with the changes.",
    "error: Enter the pull request title.",
  ]);
  expect(
    check({
      action: "create-pr",
      sourceBranch: "main",
      targetBranch: "main",
      title: "T",
    }),
  ).toEqual(["error: The branch with the changes and the target branch must differ."]);
  expect(
    check({
      action: "create-pr",
      sourceBranch: "fix",
      title: "T",
    }),
  ).toEqual([]);
  expect(check({ action: "update-pr" })).toEqual([
    "error: Enter the pull request number.",
    "error: Enter at least one change: a new title, description, target branch, or close or reopen.",
  ]);
  expect(
    check({
      action: "update-pr",
      number: "4",
      state: "close",
    }),
  ).toEqual([]);
  expect(check({ action: "comment-pr" })).toEqual([
    "error: Enter the pull request number.",
    "error: Enter the comment.",
  ]);
  expect(
    check({
      action: "comment-pr",
      number: "4",
      body: "hi",
    }),
  ).toEqual([]);
  expect(
    check({
      action: "merge-pr",
      tokenSecret: "",
    }),
  ).toEqual(["error: Enter the pull request number.", "error: Changing things on the server needs a token secret."]);
  expect(
    check({
      action: "merge-pr",
      number: "4",
      mergeMethod: "rebase",
    }),
  ).toEqual([]);
  expect(
    check({
      provider: "gitlab",
      action: "merge-pr",
      number: "4",
      mergeMethod: "rebase",
    }),
  ).toEqual([
    "error: GitLab can't rebase while merging; the project's merge method decides that. Pick merge or squash.",
  ]);
});

it("checks Phabricator settings", () => {
  const check = (config: Record<string, unknown>) =>
    messages(
      makeWorkflow(
        [
          node("t", "trigger"),
          node("g", "git", {
            provider: "phabricator",
            repo: "",
            tokenSecret: "PHAB",
            ...config,
          }),
        ],
        [edge("t", "g")],
      ),
      "g",
    );

  // No repository needed, but the server's address and a token are.
  expect(
    check({
      baseUrl: "",
      tokenSecret: "",
    }),
  ).toEqual([
    "error: Enter the Phabricator server's address.",
    "error: Phabricator needs a token secret (a Conduit API token).",
  ]);

  const server = { baseUrl: "https://phab.example.com" };

  expect(
    check({
      ...server,
      action: "create-pr",
      repo: "rP",
    }),
  ).toEqual([
    "error: Enter the diff to make the revision from, such as {{input}}.",
    "error: Enter the revision title.",
    "warning: Most Phabricator servers require a test plan.",
  ]);
  expect(
    check({
      ...server,
      action: "create-pr",
      diff: "{{input}}",
      title: "T",
    }),
  ).toEqual(["warning: Most Phabricator servers require a test plan."]);
  expect(
    check({
      ...server,
      action: "create-pr",
      diff: "{{input}}",
      title: "T",
      testPlan: "Ran it",
    }),
  ).toEqual([]);
  expect(
    check({
      ...server,
      action: "comment",
      number: "12",
      body: "hi",
    }),
  ).toEqual(["error: Enter the task or revision as T12 or D34."]);
  expect(
    check({
      ...server,
      action: "comment",
      number: "T12",
      body: "hi",
    }),
  ).toEqual([]);
  expect(
    check({
      ...server,
      action: "get-pr",
      number: "D34",
    }),
  ).toEqual([]);
  expect(
    check({
      ...server,
      action: "update-pr",
      number: "D34",
      targetBranch: "main",
    }),
  ).toEqual(["error: Phabricator revisions have no target branch to change."]);
  expect(
    check({
      ...server,
      action: "merge-pr",
      number: "D34",
    }),
  ).toEqual(["error: Phabricator revisions are landed from a working copy (arc land), not through its API."]);
});

it("checks MCP tool node settings", () => {
  const check = (config: Record<string, unknown>) =>
    messages(makeWorkflow([node("t", "trigger"), node("m", "mcp", config)], [edge("t", "m")]), "m");

  expect(check({ arguments: "{ text: {{input}} }" })).toEqual([
    "error: Pick an MCP server.",
    'error: The arguments aren\'t valid JSON. Put placeholders inside quotes: "{{input}}".',
  ]);
  expect(
    check({
      server: "files",
      arguments: "[]",
      timeoutSeconds: -1,
    }),
  ).toEqual([
    "error: Pick a tool.",
    "error: The arguments must be a JSON object, such as {}.",
    "error: Set a time limit between 0 and 3600 seconds (0 for the default).",
  ]);
  expect(
    check({
      server: "files",
      tool: "read",
      arguments: '{ "path": "{{input}}" }',
    }),
  ).toEqual([]);

  // Resources need a URI and take no arguments; prompts need a prompt.
  expect(
    check({
      server: "files",
      action: "resource",
      arguments: "not json",
    }),
  ).toEqual(["error: Pick a resource or enter its URI."]);
  expect(
    check({
      server: "files",
      action: "resource",
      uri: "file:///{{input}}",
    }),
  ).toEqual([]);
  expect(
    check({
      server: "files",
      action: "prompt",
    }),
  ).toEqual(["error: Pick a prompt."]);
  expect(
    check({
      server: "files",
      action: "prompt",
      prompt: "review",
    }),
  ).toEqual([]);
});

it("checks Browser node settings", () => {
  const workflow = makeWorkflow(
    [
      node("t", "trigger"),
      node("b", "browser", {
        url: "example.com",
        action: "selector",
        selector: "",
      }),
    ],
    [edge("t", "b")],
  );
  expect(messages(workflow, "b")).toEqual([
    "error: The URL must start with http:// or https://.",
    "error: Enter a CSS selector.",
  ]);
});

it("checks Wait node settings", () => {
  const workflow = makeWorkflow([node("t", "trigger"), node("w", "wait", { seconds: 99999 })], [edge("t", "w")]);
  expect(messages(workflow, "w")).toEqual(["error: Wait between 0 and 3600 seconds."]);
});

it("checks Filter node settings like an If node's", () => {
  const workflow = makeWorkflow(
    [
      node("t", "trigger"),
      node("f", "filter", {
        mode: "regex",
        value: "(",
      }),
    ],
    [edge("t", "f")],
  );
  expect(messages(workflow, "f")).toEqual([
    "error: The regular expression is not valid.",
    "warning: The output isn't connected to anything.",
  ]);
});

it("checks Slack node settings", () => {
  const workflow = makeWorkflow(
    [
      node("t", "trigger"),
      node("s", "slack", {
        text: " ",
        webhookSecret: "bad name",
      }),
    ],
    [edge("t", "s")],
  );
  expect(messages(workflow, "s")).toEqual([
    "error: Enter the message.",
    "error: The webhook secret name may only contain letters, digits and _.",
  ]);
});

it("checks RSS feed node settings", () => {
  const workflow = makeWorkflow(
    [
      node("t", "trigger"),
      node("r", "rss", {
        url: "feed.xml",
        limit: 500,
      }),
    ],
    [edge("t", "r")],
  );
  expect(messages(workflow, "r")).toEqual([
    "error: The feed URL must start with http:// or https://.",
    "error: Keep between 1 and 100 items.",
  ]);
});

describe("Switch node checks", () => {
  it("needs cases, without repeats", () => {
    const workflow = makeWorkflow([node("t", "trigger"), node("s", "switch", { cases: ["a", "A"] })], [edge("t", "s")]);

    expect(messages(workflow, "s")).toEqual([
      "warning: None of the branches is connected.",
      'error: The case "A" is listed twice.',
    ]);

    const empty = makeWorkflow([node("t", "trigger"), node("s", "switch", { cases: [] })], [edge("t", "s")]);

    expect(messages(empty, "s")).toContain("error: Add at least one case.");
  });

  it("reports connections from branches that no longer exist", () => {
    const workflow = makeWorkflow(
      [node("t", "trigger"), node("s", "switch", { cases: ["kept"] }), node("o", "output")],
      [edge("t", "s"), { ...edge("s", "o"), sourceHandle: "case:removed" }],
    );
    expect(messages(workflow, "s")).toEqual([
      "error: A connection starts from a branch that no longer exists. Reconnect it to one of the branches.",
    ]);
  });
});

it("checks Approval node settings", () => {
  const workflow = makeWorkflow(
    [
      node("t", "trigger"),
      node("a", "approval", {
        message: "",
        timeoutMinutes: 0,
      }),
    ],
    [edge("t", "a")],
  );
  expect(messages(workflow, "a")).toEqual([
    "warning: None of the branches is connected.",
    "error: Enter what to ask.",
    "error: Wait between 1 and 10080 minutes.",
  ]);
});

it("checks Code node settings", () => {
  const workflow = makeWorkflow(
    [
      node("t", "trigger"),
      node("c", "code", {
        code: " ",
        timeoutSeconds: 99,
      }),
    ],
    [edge("t", "c")],
  );
  expect(messages(workflow, "c")).toEqual([
    "error: Write some code.",
    "error: The time limit must be from 1 to 30 seconds.",
  ]);
});

it("checks Email node settings", () => {
  const workflow = makeWorkflow(
    [
      node("t", "trigger"),
      node("e", "email", {
        to: "",
        subject: "",
        body: " ",
      }),
    ],
    [edge("t", "e")],
  );
  expect(messages(workflow, "e")).toEqual([
    "error: Enter at least one recipient.",
    "error: Enter a subject.",
    "error: Enter the message.",
  ]);
});

it("checks Extract node settings", () => {
  const workflow = makeWorkflow(
    [
      node("t", "trigger"),
      node("x", "extract", {
        pattern: "custom",
        regex: "(",
      }),
    ],
    [edge("t", "x")],
  );
  expect(messages(workflow, "x")).toEqual(["error: The regular expression is not valid."]);
});

it("checks Date and time node settings", () => {
  const workflow = makeWorkflow(
    [
      node("t", "trigger"),
      node("d", "datetime", {
        timeZone: "Mars/Olympus",
        locale: "not a locale!",
      }),
    ],
    [edge("t", "d")],
  );
  expect(messages(workflow, "d")).toEqual([
    'error: "Mars/Olympus" isn\'t a time zone. Use a name such as Europe/Oslo or America/New_York.',
    'error: "not a locale!" isn\'t a language code. Use one such as en-US or de-DE.',
  ]);
});

it("checks File node settings", () => {
  const workflow = makeWorkflow(
    [
      node("t", "trigger"),
      node("a", "file", { path: "" }),
      node("b", "file", { path: "../x" }),
      node("c", "file", { path: "/etc/passwd" }),
    ],
    [edge("t", "a"), edge("t", "b"), edge("t", "c")],
  );

  expect(messages(workflow, "a")).toEqual(["error: Enter the file path, such as reports/today.txt."]);
  expect(messages(workflow, "b")).toEqual(['error: Paths may not contain "..".']);
  expect(messages(workflow, "c")).toEqual(["error: Use a path inside the files folder, not an absolute path."]);
});

it("keeps placeholders out of Database SQL", () => {
  const workflow = makeWorkflow(
    [node("t", "trigger"), node("d", "database", { query: "SELECT * FROM t WHERE name = '{{input}}'" })],
    [edge("t", "d")],
  );
  expect(messages(workflow, "d")).toEqual([
    "error: Don't put placeholders in the SQL; use $1, $2… (Postgres) or ? (SQLite) and list the values under Parameters.",
  ]);
});

it("checks Agent node settings", () => {
  const workflow = makeWorkflow(
    [
      node("t", "trigger"),
      node("a", "agent", {
        task: " ",
        maxTurns: 0,
      }),
      node("b", "agent", { httpTool: false }),
      node("c", "agent", { system: "Token: {{secret.KEY}}" }),
    ],
    [edge("t", "a"), edge("t", "b"), edge("t", "c")],
  );

  expect(messages(workflow, "a")).toEqual(["error: Enter the task.", "error: Allow between 1 and 100 turns."]);
  expect(messages(workflow, "b")).toEqual(["warning: No tools are switched on, so a Claude node would do the same."]);
  expect(messages(workflow, "c").some((message) => message.includes("secret"))).toBe(true);
});

it("checks the Agent's Phabricator server", () => {
  const check = (config: Record<string, unknown>) =>
    messages(
      makeWorkflow(
        [
          node("t", "trigger"),
          node("a", "agent", {
            gitTool: true,
            ...config,
          }),
        ],
        [edge("t", "a")],
      ),
      "a",
    );

  expect(
    check({
      phabricatorUrl: "phab.example.com",
      phabricatorTokenSecret: "",
    }),
  ).toEqual([
    "error: The Phabricator server's address must start with http:// or https://.",
    "error: Phabricator needs a token secret (a Conduit API token).",
  ]);
  expect(
    check({
      phabricatorUrl: "https://phab.example.com",
      phabricatorTokenSecret: "PHAB-TOKEN",
    }),
  ).toEqual(["error: The token secret name may only contain letters, digits and _."]);
  expect(check({ phabricatorUrl: "https://phab.example.com" })).toEqual([]);

  // Not checked while the Git tool is off.
  expect(
    check({
      gitTool: false,
      phabricatorUrl: "x",
      phabricatorTokenSecret: "",
    }),
  ).toEqual([]);
});

it("checks Classify node settings", () => {
  const workflow = makeWorkflow(
    [
      node("t", "trigger"),
      node("a", "classify", { categories: [] }),
      node("b", "classify", { categories: ["Bug", "bug", "Other", ""] }),
      node("c", "classify", { categories: ["x"] }),
      node("d", "output"),
    ],
    [edge("t", "a"), edge("t", "b"), edge("t", "c"), edge("c", "d", "category:y")],
  );

  expect(messages(workflow, "a")).toEqual([
    "warning: None of the branches is connected.",
    "error: Add at least one category.",
  ]);
  expect(messages(workflow, "b")).toEqual([
    "warning: None of the branches is connected.",
    'error: The category "bug" is listed twice.',
    'error: "other" is added for you; remove it from the list.',
    "error: A category is empty.",
  ]);
  expect(messages(workflow, "c")).toEqual([
    "error: A connection starts from a branch that no longer exists. Reconnect it to one of the branches.",
  ]);
});

it("checks error branch connections", () => {
  const on = node("a", "http", { url: "https://example.com" });
  const workflow = makeWorkflow(
    [
      node("t", "trigger"),
      { ...on, data: { ...on.data, errorBranch: true } },
      node("b", "http", { url: "https://example.com" }),
      node("o", "output"),
    ],
    [edge("t", "a"), edge("a", "o"), edge("t", "b"), edge("b", "o", "error")],
  );

  expect(messages(workflow, "a")).toEqual([
    "warning: The error branch isn't connected, so a failure here ends this path.",
  ]);
  expect(messages(workflow, "b")).toEqual([
    "error: A connection starts from the error branch, which is switched off. Switch it on or remove it.",
  ]);
});

it("lets only a node with one output go on after a failure", () => {
  const goingOn = (data: object) => {
    const code = node("a", "code", { code: "return 1" });

    return messages(
      makeWorkflow(
        [
          node("t", "trigger"),
          { ...code, data: { ...code.data, goOnAfterFailure: true, ...data } },
          node("o", "output"),
        ],
        [edge("t", "a"), edge("a", "o")],
      ),
      "a",
    );
  };

  expect(goingOn({})).toEqual([]);
  expect(goingOn({ errorBranch: true })).toContain(
    "error: After a failure, a node either goes on or goes down its error branch. Choose one.",
  );
  expect(
    goingOn({
      kind: "approval",
      config: { message: "Post?", timeoutMinutes: 5 },
    }),
  ).toContain("error: This node can't go on after a failure, because then no branch is picked. Use its error branch.");
});

it("checks AWS node settings", () => {
  const workflow = makeWorkflow(
    [
      node("t", "trigger"),
      node("ok", "aws", {
        bucket: "reports",
        key: "{{input}}.csv",
      }),
      node("s3", "aws", {
        action: "s3-put",
        bucket: "Bad_Bucket",
        key: "",
        region: "europe",
      }),
      node("fn", "aws", {
        action: "lambda-invoke",
        accessKeySecret: "MY-KEY",
        endpoint: "localhost:4566",
      }),
      node("q", "aws", {
        action: "sqs-send",
        queueUrl: "orders",
        content: " ",
      }),
    ],
    [edge("t", "ok"), edge("t", "s3"), edge("t", "fn"), edge("t", "q")],
  );

  expect(messages(workflow, "ok")).toEqual([]);
  expect(messages(workflow, "s3")).toEqual([
    "error: Enter the region, such as us-east-1.",
    "error: Enter the bucket's name: 3 to 63 lowercase letters, digits, dots and dashes.",
    "error: Enter the object's key, such as reports/today.csv.",
  ]);
  expect(messages(workflow, "fn")).toEqual([
    "error: The access key secret name may only contain letters, digits and _.",
    "error: The endpoint must be an http:// or https:// address.",
    "error: Enter the function's name or ARN.",
  ]);
  expect(messages(workflow, "q")).toEqual([
    "error: Enter the queue's URL, such as https://sqs.us-east-1.amazonaws.com/123456789012/orders.",
    "error: Enter the message.",
  ]);
});

it("checks Google Cloud node settings", () => {
  const workflow = makeWorkflow(
    [
      node("t", "trigger"),
      node("ok", "gcp", {
        bucket: "reports",
        object: "{{input}}.csv",
      }),
      node("gcs", "gcp", {
        action: "gcs-put",
        bucket: "B",
        object: " ",
        keySecret: "my key",
      }),
      node("run", "gcp", {
        action: "run-call",
        url: "http://report.run.app/",
        endpoint: "nope",
      }),
      node("pub", "gcp", {
        action: "pubsub-publish",
        topic: "projects/x/topics/",
        content: "",
      }),
      node("pub2", "gcp", {
        action: "pubsub-publish",
        topic: "projects/my-project/topics/orders",
      }),
    ],
    [edge("t", "ok"), edge("t", "gcs"), edge("t", "run"), edge("t", "pub"), edge("t", "pub2")],
  );

  expect(messages(workflow, "ok")).toEqual([]);
  expect(messages(workflow, "pub2")).toEqual([]);
  expect(messages(workflow, "gcs")).toEqual([
    "error: The key secret name may only contain letters, digits and _.",
    "error: Enter the bucket's name: lowercase letters, digits, dots, dashes and _.",
    "error: Enter the object's name, such as reports/today.csv.",
  ]);
  expect(messages(workflow, "run")).toEqual([
    "error: The endpoint must be an http:// or https:// address.",
    "error: Enter the service's https:// URL, such as https://report-abc123-uc.a.run.app/.",
  ]);
  expect(messages(workflow, "pub")).toEqual([
    "error: Enter the topic's name, or projects/<project>/topics/<name>.",
    "error: Enter the message.",
  ]);
});

it("checks Azure node settings", () => {
  const workflow = makeWorkflow(
    [
      node("t", "trigger"),
      node("ok", "azure", {
        container: "reports",
        blob: "{{input}}.csv",
      }),
      node("blob", "azure", {
        action: "blob-put",
        container: "Reports",
        blob: "",
        storageSecret: "my-secret",
      }),
      node("fn", "azure", {
        action: "function-call",
        url: "http://app.azurewebsites.net/api/x",
      }),
      node("local", "azure", {
        action: "function-call",
        url: "http://localhost:7071/api/x",
      }),
      node("bus", "azure", {
        action: "servicebus-send",
        queue: "",
        content: "",
      }),
    ],
    [edge("t", "ok"), edge("t", "blob"), edge("t", "fn"), edge("t", "local"), edge("t", "bus")],
  );

  expect(messages(workflow, "ok")).toEqual([]);
  expect(messages(workflow, "local")).toEqual([]);
  expect(messages(workflow, "blob")).toEqual([
    "error: The storage secret name may only contain letters, digits and _.",
    "error: Enter the container's name: 3 to 63 lowercase letters, digits and dashes.",
    "error: Enter the blob's name, such as reports/today.csv.",
  ]);
  expect(messages(workflow, "fn")).toEqual([
    "error: Enter the function's https:// URL, such as https://my-app.azurewebsites.net/api/report.",
  ]);
  expect(messages(workflow, "bus")).toEqual(["error: Enter the queue's name.", "error: Enter the message."]);
});

it("checks the nodes a model placeholder refers to", () => {
  const workflow = makeWorkflow(
    [
      node("t", "trigger"),
      node("ok", "claude", { model: "{{input.model}}" }),
      node("late", "claude", { model: "{{node.after.model}}" }),
      node("after", "template"),
    ],
    [edge("t", "ok"), edge("ok", "late"), edge("late", "after")],
  );

  expect(messages(workflow, "ok")).toEqual([]);
  expect(messages(workflow, "late")).toEqual([
    "error: {{node.after}} refers to a node that doesn't run before this one.",
  ]);
});

it("checks X node settings", () => {
  const workflow = makeWorkflow(
    [
      node("t", "trigger"),
      node("ok", "x", {
        account: "x:1",
        text: "{{input}}",
      }),
      node("bad", "x", {
        account: "",
        text: " ",
      }),
      node("long", "x", {
        account: "x:1",
        text: "a".repeat(281),
      }),
      node("reply", "x", {
        account: "x:1",
        action: "reply",
        replyTo: "",
      }),
      node("mentions", "x", {
        account: "x:1",
        action: "mentions",
        maxResults: 500,
      }),
    ],
    ["ok", "bad", "long", "reply", "mentions"].map((id) => edge("t", id)),
  );

  expect(messages(workflow, "ok")).toEqual([]);
  expect(messages(workflow, "bad")).toEqual([
    "error: Choose the X account to use (connect one under Settings).",
    "error: Enter the post's text, or a file.",
  ]);
  expect(messages(workflow, "long")).toEqual(["warning: Posts over 280 characters need X Premium."]);
  expect(messages(workflow, "reply")).toEqual(["error: Enter the post to reply to (its id or address)."]);
  expect(messages(workflow, "mentions")).toEqual(["error: Read between 5 and 100 mentions."]);
});

it("checks Facebook node settings", () => {
  const workflow = makeWorkflow(
    [
      node("t", "trigger"),
      node("ok", "facebook", {
        account: "meta:1",
        page: "p1",
      }),
      node("nopage", "facebook", {
        account: "meta:1",
        page: "",
        message: "",
        link: "",
      }),
      node("comments", "facebook", {
        account: "meta:1",
        page: "p1",
        action: "comments",
        postId: "",
        limit: 0,
      }),
    ],
    ["ok", "nopage", "comments"].map((id) => edge("t", id)),
  );

  expect(messages(workflow, "ok")).toEqual([]);
  expect(messages(workflow, "nopage")).toEqual([
    "error: Choose the Page.",
    "error: Enter the post's message, a link or a file.",
  ]);
  expect(messages(workflow, "comments")).toEqual([
    "error: Enter the post's id.",
    "error: Read between 1 and 100 comments.",
  ]);
});

it("checks Instagram node settings", () => {
  const workflow = makeWorkflow(
    [
      node("t", "trigger"),
      node("ok", "instagram", {
        account: "meta:1",
        page: "p1",
        mediaUrl: "{{input}}",
      }),
      node("http", "instagram", {
        account: "meta:1",
        page: "p1",
        mediaUrl: "http://example.com/a.jpg",
      }),
      node("long", "instagram", {
        account: "meta:1",
        page: "",
        mediaUrl: "",
        caption: "a".repeat(2201),
      }),
    ],
    ["ok", "http", "long"].map((id) => edge("t", id)),
  );

  expect(messages(workflow, "ok")).toEqual([]);
  expect(messages(workflow, "http")).toEqual([
    "error: Instagram fetches photos itself, so give a public https:// address.",
  ]);
  expect(messages(workflow, "long")).toEqual([
    "error: Choose the Instagram account.",
    "error: Enter the photo's public address.",
    "error: Captions can be at most 2200 characters.",
  ]);
});

it("checks Reddit node settings", () => {
  const workflow = makeWorkflow(
    [
      node("t", "trigger"),
      node("ok", "reddit", {
        account: "reddit:1",
        subreddit: "webdev",
        title: "{{input}}",
      }),
      node("post", "reddit", {
        account: "",
        subreddit: "a b",
        title: "",
        kind: "link",
        url: "",
      }),
      node("comment", "reddit", {
        account: "reddit:1",
        action: "comment",
        thingId: "",
        text: "",
      }),
    ],
    ["ok", "post", "comment"].map((id) => edge("t", id)),
  );

  expect(messages(workflow, "ok")).toEqual([]);
  expect(messages(workflow, "post")).toEqual([
    "error: Choose the Reddit account to use (connect one under Settings).",
    "error: Enter the subreddit's name, such as webdev.",
    "error: Enter the post's title.",
    "error: Enter the link's address.",
  ]);
  expect(messages(workflow, "comment")).toEqual([
    "error: Enter the post (t3_…) or comment (t1_…) to reply to.",
    "error: Enter the comment.",
  ]);
});

it("checks LinkedIn node settings", () => {
  const workflow = makeWorkflow(
    [
      node("t", "trigger"),
      node("ok", "linkedin", { account: "linkedin:1" }),
      node("org", "linkedin", {
        account: "linkedin:1",
        author: "organization",
        organizationId: "x",
        visibility: "CONNECTIONS",
      }),
    ],
    ["ok", "org"].map((id) => edge("t", id)),
  );

  expect(messages(workflow, "ok")).toEqual([]);
  expect(messages(workflow, "org")).toEqual([
    "error: Enter the company page's organization id (the number in its admin address).",
    "error: Company page posts can only be public.",
  ]);
});

it("checks replies to comments", () => {
  const nodes = [
    node("facebook", "facebook", {
      account: "meta:1",
      page: "1",
      action: "reply",
      message: "",
    }),
    node("instagram", "instagram", {
      account: "meta:1",
      page: "1",
      action: "reply",
      caption: "",
    }),
    node("reddit", "reddit", {
      account: "reddit:1",
      action: "comments",
      limit: 0,
    }),
    node("linkedin", "linkedin", {
      account: "linkedin:1",
      action: "comment",
      text: "",
    }),
    // A post's own settings don't matter to a reply.
    node("ok", "facebook", {
      account: "meta:1",
      page: "1",
      action: "reply",
      commentId: "{{input}}",
      link: "https://example.com",
      file: "a.jpg",
    }),
  ];
  const workflow = makeWorkflow(
    [node("t", "trigger"), ...nodes],
    nodes.map(({ id }) => edge("t", id)),
  );
  const noReply = ["error: Enter the id of the comment to reply to.", "error: Enter the reply."];

  expect(messages(workflow, "facebook")).toEqual(noReply);
  expect(messages(workflow, "instagram")).toEqual(noReply);
  expect(messages(workflow, "reddit")).toEqual([
    "error: Enter the post (t3_…, or its address) whose comments to read.",
    "error: Read between 1 and 100 comments.",
  ]);
  expect(messages(workflow, "linkedin")).toEqual([
    "error: Enter the post or comment to answer (its address or URN).",
    "error: Enter the comment.",
  ]);
  expect(messages(workflow, "ok")).toEqual([]);
});

it("checks the files that posts have", () => {
  const nodes = [
    node("reel", "instagram", {
      account: "meta:1",
      page: "1",
      action: "reel",
      mediaUrl: "videos/clip.mp4",
    }),
    node("insecure", "tiktok", {
      account: "tiktok:1",
      videoUrl: "http://example.com/clip.mp4",
    }),
    node("both", "facebook", {
      account: "meta:1",
      page: "1",
      link: "https://example.com",
      file: "a.jpg",
    }),
    node("picture", "reddit", {
      account: "reddit:1",
      subreddit: "cats",
      title: "Cat",
      kind: "image",
    }),
    node("only", "x", {
      account: "x:1",
      text: "",
      file: "a.jpg",
    }),
    node("outside", "linkedin", {
      account: "linkedin:1",
      file: "/etc/a.jpg",
    }),
  ];
  const workflow = makeWorkflow(
    [node("t", "trigger"), ...nodes],
    nodes.map(({ id }) => edge("t", id)),
  );

  expect(messages(workflow, "reel")).toEqual([]);
  expect(messages(workflow, "insecure")).toEqual(["error: The video's address must start with https://."]);
  expect(messages(workflow, "both")).toEqual(["error: A post has a link or a file, not both."]);
  expect(messages(workflow, "picture")).toEqual(["error: Enter the picture's path or address."]);
  expect(messages(workflow, "only")).toEqual([]);
  expect(messages(workflow, "outside")).toEqual(["error: Use a path inside the files folder, not an absolute path."]);
});

it("checks TikTok node settings", () => {
  const workflow = makeWorkflow(
    [
      node("t", "trigger"),
      node("ok", "tiktok", {
        account: "tiktok:1",
        videoUrl: "{{input}}",
      }),
      node("public", "tiktok", {
        account: "tiktok:1",
        videoUrl: "ftp://x/v.mp4",
        privacy: "PUBLIC_TO_EVERYONE",
      }),
    ],
    ["ok", "public"].map((id) => edge("t", id)),
  );

  expect(messages(workflow, "ok")).toEqual([]);
  expect(messages(workflow, "public")).toEqual([
    "error: Give the file as a path in the files folder, or an https:// address.",
    'warning: Until TikTok has reviewed the app, only "Only me" works; other choices are refused.',
  ]);
});

it("checks Telegram node settings", () => {
  const workflow = makeWorkflow(
    [
      node("t", "trigger"),
      node("ok", "telegram", { chatId: "{{input}}" }),
      node("channel", "telegram", {
        chatId: "@acme_news",
        text: "x".repeat(5000),
        parseMode: "HTML",
      }),
      node("bad", "telegram", {
        chatId: "my group",
        text: "",
        replyTo: "last",
        tokenSecret: "BOT TOKEN",
      }),
      node("read", "telegram", {
        action: "updates",
        limit: 0,
      }),
    ],
    ["ok", "channel", "bad", "read"].map((id) => edge("t", id)),
  );

  expect(messages(workflow, "ok")).toEqual([]);
  expect(messages(workflow, "channel")).toEqual([]);
  expect(messages(workflow, "bad")).toEqual([
    "error: The bot token secret name may only contain letters, digits and _.",
    "error: The chat must be its id (a number) or a public channel's @name.",
    "error: Enter the message, or a file to send.",
    "error: The message to reply to must be its id.",
  ]);
  expect(messages(workflow, "read")).toEqual(["error: Read between 1 and 100 messages."]);
});

it("checks WhatsApp node settings", () => {
  const workflow = makeWorkflow(
    [
      node("t", "trigger"),
      node("ok", "whatsapp", {
        phoneNumberId: "1065",
        to: "+1 (415) 555-0100",
      }),
      node("tpl", "whatsapp", {
        phoneNumberId: "1065",
        to: "{{input}}",
        mode: "template",
        template: "",
      }),
      node("bad", "whatsapp", {
        phoneNumberId: "+1 415",
        to: "555",
        text: "",
        language: "English",
      }),
    ],
    ["ok", "tpl", "bad"].map((id) => edge("t", id)),
  );

  expect(messages(workflow, "ok")).toEqual([]);
  expect(messages(workflow, "tpl")).toEqual(["error: Enter the approved template's name."]);
  expect(messages(workflow, "bad")).toEqual([
    "error: Enter the phone number id: a number from the app's WhatsApp › API setup page.",
    "error: Give the recipient's number with its country code, such as +44 7700 900123.",
    "error: Enter the message, or a file to send.",
  ]);
});

it("checks the files that messages send", () => {
  const nodes = [
    node("photo", "telegram", {
      chatId: "42",
      text: "",
      file: "photos/{{input}}.jpg",
    }),
    node("caption", "telegram", {
      chatId: "42",
      text: "x".repeat(1025),
      file: "https://example.com/a.jpg",
    }),
    node("outside", "telegram", {
      chatId: "42",
      file: "../a.jpg",
    }),
    node("viber", "viber", {
      receivers: "a1",
      file: "a.jpg",
    }),
    node("template", "whatsapp", {
      phoneNumberId: "1065",
      to: "+14155550100",
      mode: "template",
      template: "shipped",
      file: "a.jpg",
      headerText: "Hi",
      buttons: "url: order-{{input}}\n\nSTOP",
    }),
  ];
  const workflow = makeWorkflow(
    [node("t", "trigger"), ...nodes],
    nodes.map(({ id }) => edge("t", id)),
  );

  expect(messages(workflow, "photo")).toEqual([]);
  expect(messages(workflow, "caption")).toEqual(["error: Telegram captions can be at most 1024 characters."]);
  expect(messages(workflow, "outside")).toEqual(['error: Paths may not contain "..".']);
  expect(messages(workflow, "viber")).toEqual([
    "error: Viber fetches the file itself, so give a public https:// address.",
  ]);
  expect(messages(workflow, "template")).toEqual([
    "error: A template's header is a file or a text, not both.",
    'error: Write each button as "url: <ending>" or "reply: <payload>"; "STOP" is neither.',
  ]);
});

it("reads WhatsApp numbers the way people write them", async () => {
  const { whatsappNumber } = await import("#lib/common/messaging/recipients.ts");

  expect(whatsappNumber("+44 7700 900123")).toBe("447700900123");
  expect(whatsappNumber("0044-7700-900123")).toBe("447700900123");
  expect(whatsappNumber("(415) 555 0100")).toBe("4155550100");
  expect(whatsappNumber("07700 900123")).toBe("");
  expect(whatsappNumber("call me")).toBe("");
});

it("checks Viber node settings", () => {
  const workflow = makeWorkflow(
    [
      node("t", "trigger"),
      node("ok", "viber", { receivers: "01234567890A=\n{{input}}" }),
      node("bad", "viber", {
        receivers: Array.from({ length: 301 }, (_, i) => `id${i}`).join("\n"),
        text: "",
        senderName: "A sender name that is far too long",
      }),
    ],
    ["ok", "bad"].map((id) => edge("t", id)),
  );

  expect(messages(workflow, "ok")).toEqual([]);
  expect(messages(workflow, "bad")).toEqual([
    "error: Viber broadcasts reach at most 300 people.",
    "error: Enter the message, or a file to send.",
    "error: Give the sender a name of 1 to 28 characters.",
  ]);
});

it("checks Messenger node settings", () => {
  const workflow = makeWorkflow(
    [
      node("t", "trigger"),
      node("ok", "messenger", {
        account: "meta:1",
        page: "p1",
        recipient: "{{input}}",
      }),
      node("bad", "messenger", {
        account: "meta:1",
        recipient: "Bo",
        text: "",
      }),
      node("list", "messenger", {
        action: "conversations",
        limit: 500,
      }),
    ],
    ["ok", "bad", "list"].map((id) => edge("t", id)),
  );

  expect(messages(workflow, "ok")).toEqual([]);
  expect(messages(workflow, "bad")).toEqual([
    "error: Choose the Page to send from.",
    "error: The person's id is a number: their id for this Page.",
    "error: Enter the message, or a file to send.",
  ]);
  expect(messages(workflow, "list")).toEqual([
    "error: Choose the Facebook account to use (connect one under Settings).",
    "error: List between 1 and 100 conversations.",
  ]);
});

it("checks Teams node settings when it sends as an account", () => {
  const team = "fbe2bf47-16c8-47cf-b4a5-4b9b187c508b";
  const channel = `https://teams.microsoft.com/l/channel/19%3Aabc%40thread.tacv2/General?groupId=${team}`;
  const workflow = makeWorkflow(
    [
      node("t", "trigger"),
      node("hook", "teams", {}),
      node("ok", "teams", {
        via: "account",
        account: "microsoft:1",
        channel,
      }),
      node("reply", "teams", {
        via: "account",
        account: "microsoft:1",
        action: "reply",
        message: `https://teams.microsoft.com/l/message/19:abc@thread.tacv2/123?groupId=${team}`,
      }),
      node("bad", "teams", {
        via: "account",
        action: "chat",
        chat: "Bo",
        text: "",
      }),
      node("read", "teams", {
        via: "account",
        account: "microsoft:1",
        action: "read-channel",
        channel: "General",
        limit: 99,
      }),
    ],
    ["hook", "ok", "reply", "bad", "read"].map((id) => edge("t", id)),
  );

  expect(messages(workflow, "hook")).toEqual([]);
  expect(messages(workflow, "ok")).toEqual([]);
  expect(messages(workflow, "reply")).toEqual([]);
  expect(messages(workflow, "bad")).toEqual([
    "error: Choose the Microsoft account to use (connect one under Settings).",
    "error: The chat must be its link or its id (19:…).",
    "error: Enter the message, or a file to send.",
  ]);
  expect(messages(workflow, "read")).toEqual([
    "error: The channel must be its link (its ⋯ menu › Get link to channel).",
    "error: Read between 1 and 50 messages.",
  ]);
});

it("checks Embeddings node settings", () => {
  const workflow = makeWorkflow(
    [
      node("t", "trigger"),
      node("ok", "embeddings", {
        provider: "ollama",
        items: "{{input}}",
      }),
      node("bad", "embeddings", {
        query: "",
        topK: 0,
      }),
    ],
    ["ok", "bad"].map((id) => edge("t", id)),
  );

  expect(messages(workflow, "ok")).toEqual([]);
  expect(messages(workflow, "bad")).toEqual([
    "error: Choose a provider that makes embeddings: an OpenAI-compatible API or Gemini (Settings › Providers).",
    "error: Enter the query to compare the items with.",
    "error: Enter the items: a JSON list, or one per line.",
    "error: Output between 1 and 100 items.",
  ]);
});

it("checks {{inputs.<name>}} against the nodes connected into the node", () => {
  const named = (
    original: ReturnType<typeof node>,
    label: string,
  ) => ({
    ...original,
    data: { ...original.data, label },
  });
  const workflow = makeWorkflow(
    [
      named(node("t", "trigger"), "Start"),
      named(node("a", "template", { template: "{{input}}" }), "Feed"),
      named(node("b", "template", { template: "{{input}}" }), "feed"),
      node("ok", "template", { template: "{{inputs.Start}}" }),
      node("join", "template", { template: "{{inputs.Feed}} {{inputs.Weather}} {{inputs.a}}" }),
      node("lone", "template", { template: "{{inputs.Anything}}" }),
    ],
    [edge("t", "a"), edge("t", "b"), edge("t", "ok"), edge("a", "join"), edge("b", "join")],
  );

  expect(messages(workflow, "ok")).toEqual([]);
  expect(messages(workflow, "join")).toEqual([
    'warning: {{inputs.Feed}}: 2 connected nodes are named "Feed"; rename one, or use its id.',
    'error: {{inputs.Weather}}: no connected node is named "Weather". Connected: "Feed", "feed".',
  ]);
  expect(messages(workflow, "lone")).toContain("error: {{inputs.Anything}}: nothing is connected to this node.");
});
