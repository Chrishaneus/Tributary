import type { NodeConfigMap, NodeKind } from "#lib/common/types.ts";

/** The server's default model, when neither a node nor its workflow chooses one (DEFAULT_CLAUDE_MODEL overrides it). */
export const DEFAULT_MODEL = "claude-opus-5-5";

export const NODE_DEFAULTS: {
  [K in NodeKind]: {
    label: string;
    config: NodeConfigMap[K];
  };
} = {
  trigger: { label: "Manual trigger", config: { sampleInput: "" } },
  classify: {
    label: "Classify",
    config: {
      // Empty: the app's default provider.
      provider: "",
      // Empty: the workflow's default model.
      model: "",
      fallbackModel: "",
      text: "{{input}}",
      categories: ["question", "bug report", "feature request"],
      instructions: "",
      effort: "low",
    },
  },
  embeddings: {
    label: "Embeddings",
    config: { provider: "", model: "", query: "{{input}}", items: "", field: "", topK: 5 },
  },
  agent: {
    label: "Agent",
    config: {
      // Empty: the app's default provider.
      provider: "",
      // Empty: the workflow's default model.
      model: "",
      fallbackModel: "",
      system: "",
      task: "{{input}}",
      effort: "medium",
      maxTokens: 16000,
      maxTurns: 10,
      httpTool: true,
      pageTool: false,
      gitTool: false,
      mcpServers: [],
      mcpAsk: [],
      gitTokenSecret: "GITHUB_TOKEN",
      phabricatorUrl: "",
      phabricatorTokenSecret: "PHABRICATOR_TOKEN",
      webSearch: false,
      webFetch: false,
    },
  },
  claude: {
    label: "Claude",
    config: {
      // Empty: the app's default provider.
      provider: "",
      // Empty: the workflow's default model.
      model: "",
      fallbackModel: "",
      system: "",
      prompt: "{{input}}",
      effort: "medium",
      maxTokens: 16000,
      outputFormat: "text",
      jsonSchema: "",
      showThinking: false,
      webSearch: false,
      webFetch: false,
      retries: 0,
      timeoutSeconds: 0,
      forEach: false,
    },
  },
  http: {
    label: "HTTP request",
    config: {
      method: "GET",
      url: "https://",
      headers: "{}",
      body: "",
      retries: 0,
      timeoutSeconds: 0,
      forEach: false,
      extractText: false,
    },
  },
  email: {
    label: "Email",
    config: { to: "", subject: "", body: "{{input}}", html: false, from: "", smtpSecret: "SMTP_URL" },
  },
  teams: {
    label: "Teams",
    config: {
      text: "{{input}}",
      webhookSecret: "TEAMS_WEBHOOK_URL",
      via: "webhook",
      account: "",
      action: "channel",
      channel: "",
      chat: "",
      message: "",
      format: "text",
      limit: 20,
    },
  },
  discord: { label: "Discord", config: { text: "{{input}}", webhookSecret: "DISCORD_WEBHOOK_URL" } },
  slack: { label: "Slack", config: { text: "{{input}}", webhookSecret: "SLACK_WEBHOOK_URL" } },
  whatsapp: {
    label: "WhatsApp",
    config: {
      tokenSecret: "WHATSAPP_TOKEN",
      phoneNumberId: "",
      to: "",
      mode: "text",
      text: "{{input}}",
      template: "",
      language: "en_US",
      params: "",
    },
  },
  messenger: {
    label: "Messenger",
    config: { account: "", page: "", action: "send", recipient: "", text: "{{input}}", tag: "none", limit: 25 },
  },
  viber: {
    label: "Viber",
    config: { tokenSecret: "VIBER_TOKEN", receivers: "", text: "{{input}}", senderName: "Tributary" },
  },
  telegram: {
    label: "Telegram",
    config: {
      action: "send",
      tokenSecret: "TELEGRAM_BOT_TOKEN",
      chatId: "",
      text: "{{input}}",
      parseMode: "none",
      replyTo: "",
      silent: false,
      limit: 20,
    },
  },
  git: {
    label: "Git",
    config: {
      provider: "github",
      baseUrl: "",
      action: "list-issues",
      repo: "",
      path: "",
      ref: "",
      number: "",
      title: "",
      body: "",
      sourceBranch: "",
      targetBranch: "",
      diff: "",
      testPlan: "",
      draft: false,
      state: "",
      mergeMethod: "merge",
      tokenSecret: "GITHUB_TOKEN",
    },
  },
  rss: { label: "RSS feed", config: { url: "{{input}}", limit: 20 } },
  mcp: {
    label: "MCP tool",
    config: { server: "", action: "tool", tool: "", uri: "", prompt: "", arguments: "{}", timeoutSeconds: 0 },
  },
  browser: {
    label: "Browser",
    config: { url: "{{input}}", action: "text", selector: "", waitFor: "", retries: 0, timeoutSeconds: 0 },
  },
  code: {
    label: "Code",
    config: {
      code: "// `input` is the text from the connected nodes; `data` is the same parsed as JSON (or null).\n// What you return becomes this node's output.\nreturn input.trim().toUpperCase();",
      timeoutSeconds: 5,
    },
  },
  template: { label: "Template", config: { template: "{{input}}", forEach: false } },
  call: { label: "Call workflow", config: { workflowId: "", input: "{{input}}" } },
  approval: {
    label: "Approval",
    config: { message: "Approve this?\n\n{{input}}", timeoutMinutes: 60 },
  },
  switch: {
    label: "Switch",
    config: { mode: "equals", field: "", cases: ["first", "second"], caseSensitive: false },
  },
  condition: {
    label: "If",
    config: { mode: "contains", value: "", field: "", caseSensitive: false },
  },
  split: { label: "Split", config: { mode: "lines", separator: "," } },
  extract: { label: "Extract", config: { pattern: "emails", regex: "", caseSensitive: false, unique: true } },
  json: { label: "JSON", config: { path: "", pretty: true } },
  wait: { label: "Wait", config: { seconds: 5 } },
  database: {
    label: "Database",
    config: {
      engine: "postgres",
      connectionSecret: "DATABASE_URL",
      sqlitePath: "",
      query: "SELECT 1 AS ok",
      params: "",
      maxRows: 100,
    },
  },
  file: { label: "File", config: { action: "read", path: "", content: "{{input}}" } },
  aws: {
    label: "AWS",
    config: {
      action: "s3-get",
      region: "us-east-1",
      bucket: "",
      key: "",
      content: "{{input}}",
      functionName: "",
      queueUrl: "",
      accessKeySecret: "AWS_ACCESS_KEY_ID",
      secretKeySecret: "AWS_SECRET_ACCESS_KEY",
      sessionTokenSecret: "",
      endpoint: "",
    },
  },
  gcp: {
    label: "Google Cloud",
    config: {
      action: "gcs-get",
      bucket: "",
      object: "",
      content: "{{input}}",
      url: "",
      method: "POST",
      topic: "",
      keySecret: "GCP_SERVICE_ACCOUNT",
      endpoint: "",
    },
  },
  facebook: {
    label: "Facebook",
    config: { account: "", page: "", action: "post", message: "{{input}}", link: "", postId: "", limit: 25 },
  },
  instagram: {
    label: "Instagram",
    config: { account: "", page: "", action: "image", mediaUrl: "", caption: "{{input}}", mediaId: "", limit: 25 },
  },
  reddit: {
    label: "Reddit",
    config: {
      account: "",
      action: "post",
      subreddit: "",
      kind: "self",
      title: "",
      text: "{{input}}",
      url: "",
      thingId: "",
      limit: 25,
    },
  },
  linkedin: {
    label: "LinkedIn",
    config: { account: "", author: "person", organizationId: "", text: "{{input}}", visibility: "PUBLIC" },
  },
  tiktok: {
    label: "TikTok",
    config: { account: "", videoUrl: "", title: "{{input}}", privacy: "SELF_ONLY", disableComment: false },
  },
  x: { label: "X", config: { account: "", action: "post", text: "{{input}}", replyTo: "", maxResults: 20 } },
  azure: {
    label: "Azure",
    config: {
      action: "blob-get",
      container: "",
      blob: "",
      content: "{{input}}",
      url: "",
      method: "POST",
      queue: "",
      storageSecret: "AZURE_STORAGE_CONNECTION_STRING",
      serviceBusSecret: "AZURE_SERVICEBUS_CONNECTION_STRING",
      functionKeySecret: "",
    },
  },
  datetime: {
    label: "Date and time",
    config: {
      source: "now",
      field: "",
      shiftAmount: 0,
      shiftUnit: "days",
      format: "datetime",
      timeZone: "",
      locale: "en-US",
    },
  },
  csv: { label: "CSV", config: { direction: "parse", delimiter: ",", header: true } },
  aggregate: { label: "Aggregate", config: { operation: "count", field: "", groupBy: "" } },
  limit: { label: "Limit", config: { take: 10, skip: 0, from: "start" } },
  sort: { label: "Sort", config: { field: "", order: "asc", compareAs: "auto" } },
  filter: {
    label: "Filter",
    config: { mode: "contains", value: "", field: "", caseSensitive: false, keep: "matching" },
  },
  merge: { label: "Merge", config: { mode: "object", separator: "\n\n" } },
  output: { label: "Output", config: { label: "Result" } },
};

export const NODE_META: Record<
  NodeKind,
  {
    title: string;
    description: string;
    color: string;
    icon: string;
  }
> = {
  trigger: { title: "Manual trigger", description: "Starts the workflow with an input", color: "#f59e0b", icon: "▶" },
  classify: {
    title: "Classify",
    description: "Let Claude pick a category and branch on it",
    color: "#b45309",
    icon: "⑂",
  },
  agent: { title: "Agent", description: "Let Claude use tools over several steps", color: "#c2410c", icon: "✧" },
  claude: { title: "Claude", description: "Ask Claude to process the input", color: "#d97757", icon: "✦" },
  embeddings: {
    title: "Embeddings",
    description: "Find the items most like a query",
    color: "#0d9488",
    icon: "≈",
  },
  http: { title: "HTTP request", description: "Call an external URL or API", color: "#3b82f6", icon: "⇄" },
  email: { title: "Email", description: "Send an email", color: "#3b82f6", icon: "✉" },
  teams: { title: "Teams message", description: "Post to a Teams channel or chat", color: "#6264a7", icon: "T" },
  discord: {
    title: "Discord message",
    description: "Post a message to a Discord channel",
    color: "#5865f2",
    icon: "◈",
  },
  slack: { title: "Slack message", description: "Post a message to a Slack channel", color: "#a855f7", icon: "#" },
  whatsapp: { title: "WhatsApp", description: "Send a message from a business number", color: "#25d366", icon: "✆" },
  messenger: {
    title: "Messenger",
    description: "Message someone who wrote to a Facebook Page",
    color: "#0866ff",
    icon: "✉",
  },
  viber: { title: "Viber", description: "Send a message as a bot", color: "#7360f2", icon: "☏" },
  telegram: { title: "Telegram", description: "Send a message as a bot", color: "#229ed9", icon: "➤" },
  git: {
    title: "Git",
    description: "GitHub, GitLab or Phabricator: issues, pull requests, files",
    color: "#f97316",
    icon: "⎇",
  },
  mcp: {
    title: "MCP tool",
    description: "Call a tool, read a resource or get a prompt from an MCP server",
    color: "#8b5cf6",
    icon: "⧉",
  },
  rss: { title: "RSS feed", description: "Read the newest items of a feed", color: "#fb923c", icon: "◉" },
  browser: { title: "Browser", description: "Open a page in a real browser", color: "#06b6d4", icon: "◎" },
  code: { title: "Code", description: "Run a JavaScript snippet", color: "#64748b", icon: "</>" },
  template: { title: "Template", description: "Reshape text with placeholders", color: "#8b5cf6", icon: "{ }" },
  call: { title: "Call workflow", description: "Run another saved workflow as one step", color: "#0f766e", icon: "↪" },
  approval: { title: "Approval", description: "Wait for a person to approve", color: "#f43f5e", icon: "✋" },
  switch: { title: "Switch", description: "Branch on one of several values", color: "#0ea5e9", icon: "⑃" },
  condition: { title: "If", description: "Branch on the input's content", color: "#10b981", icon: "⑂" },
  split: { title: "Split", description: "Turn text into a list of items", color: "#ec4899", icon: "☰" },
  extract: { title: "Extract", description: "Pull emails, links or patterns out of text", color: "#84cc16", icon: "⌕" },
  json: { title: "JSON", description: "Pick a field from JSON", color: "#14b8a6", icon: "{·}" },
  database: { title: "Database", description: "Read from Postgres or SQLite", color: "#0369a1", icon: "⛁" },
  file: { title: "File", description: "Read or write files in the data folder", color: "#78716c", icon: "▤" },
  aws: { title: "AWS", description: "S3 files, Lambda functions and SQS queues", color: "#f59e0b", icon: "☁" },
  gcp: {
    title: "Google Cloud",
    description: "Cloud Storage files, Cloud Run services and Pub/Sub",
    color: "#4285f4",
    icon: "☁",
  },
  facebook: { title: "Facebook", description: "Post to a Page, or read comments", color: "#1877f2", icon: "f" },
  instagram: {
    title: "Instagram",
    description: "Publish a photo or reel, or read comments",
    color: "#e1306c",
    icon: "◎",
  },
  reddit: { title: "Reddit", description: "Post, comment, or read new posts", color: "#ff4500", icon: "◉" },
  linkedin: { title: "LinkedIn", description: "Post as yourself or a company page", color: "#0a66c2", icon: "in" },
  tiktok: { title: "TikTok", description: "Post a video", color: "#25f4ee", icon: "♪" },
  x: { title: "X", description: "Post, reply, or read mentions", color: "#a3a3a3", icon: "𝕏" },
  azure: {
    title: "Azure",
    description: "Blob Storage files, Azure Functions and Service Bus",
    color: "#0078d4",
    icon: "☁",
  },
  datetime: {
    title: "Date and time",
    description: "The current time, or a date shifted and formatted",
    color: "#f59e0b",
    icon: "◷",
  },
  csv: { title: "CSV", description: "Turn CSV into a list, or a list into CSV", color: "#22c55e", icon: "▦" },
  aggregate: { title: "Aggregate", description: "Count, sum or average a list", color: "#0d9488", icon: "Σ" },
  limit: { title: "Limit", description: "Keep the first or last items of a list", color: "#14b8a6", icon: "⊟" },
  sort: { title: "Sort", description: "Sort a list by a field", color: "#10b981", icon: "⇅" },
  filter: { title: "Filter", description: "Keep the list items that match", color: "#22c55e", icon: "⧩" },
  merge: { title: "Merge", description: "Combine several inputs into one", color: "#eab308", icon: "⋈" },
  wait: { title: "Wait", description: "Pause before passing the input on", color: "#a3a3a3", icon: "⏱" },
  output: { title: "Output", description: "Collects the final result", color: "#64748b", icon: "■" },
};

/** The node palette, by category, in the order the sidebar shows them. Every node kind appears once. */
export const PALETTE: {
  title: string;
  kinds: NodeKind[];
}[] = [
  { title: "Start", kinds: ["trigger"] },
  { title: "AI", kinds: ["claude", "agent", "classify", "embeddings"] },
  {
    title: "Connect",
    kinds: ["http", "git", "browser", "rss", "database", "file", "aws", "gcp", "azure", "mcp"],
  },
  { title: "Messaging", kinds: ["slack", "discord", "teams", "telegram", "whatsapp", "messenger", "viber", "email"] },
  { title: "Social", kinds: ["facebook", "instagram", "x", "reddit", "linkedin", "tiktok"] },
  { title: "Logic", kinds: ["condition", "switch", "approval", "call", "merge", "wait", "code", "template"] },
  {
    title: "Lists and data",
    kinds: ["split", "filter", "sort", "limit", "aggregate", "json", "extract", "csv", "datetime"],
  },
  { title: "Finish", kinds: ["output"] },
];
