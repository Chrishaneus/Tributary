import type { NodeConfigMap, NodeKind } from "#lib/common/types.ts";

export const DEFAULT_MODEL = "claude-opus-5-5";

export const NODE_DEFAULTS: { [K in NodeKind]: { label: string; config: NodeConfigMap[K] } } = {
  trigger: { label: "Manual trigger", config: { sampleInput: "" } },
  claude: {
    label: "Claude",
    config: {
      model: DEFAULT_MODEL,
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
  teams: { label: "Teams", config: { text: "{{input}}", webhookSecret: "TEAMS_WEBHOOK_URL" } },
  discord: { label: "Discord", config: { text: "{{input}}", webhookSecret: "DISCORD_WEBHOOK_URL" } },
  slack: { label: "Slack", config: { text: "{{input}}", webhookSecret: "SLACK_WEBHOOK_URL" } },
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
      tokenSecret: "GITHUB_TOKEN",
    },
  },
  rss: { label: "RSS feed", config: { url: "{{input}}", limit: 20 } },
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
  json: { label: "JSON", config: { path: "", pretty: true } },
  wait: { label: "Wait", config: { seconds: 5 } },
  filter: {
    label: "Filter",
    config: { mode: "contains", value: "", field: "", caseSensitive: false, keep: "matching" },
  },
  merge: { label: "Merge", config: { mode: "object", separator: "\n\n" } },
  output: { label: "Output", config: { label: "Result" } },
};

export const NODE_META: Record<NodeKind, { title: string; description: string; color: string; icon: string }> = {
  trigger: { title: "Manual trigger", description: "Starts the workflow with an input", color: "#f59e0b", icon: "▶" },
  claude: { title: "Claude", description: "Ask Claude to process the input", color: "#d97757", icon: "✦" },
  http: { title: "HTTP request", description: "Call an external URL or API", color: "#3b82f6", icon: "⇄" },
  email: { title: "Email", description: "Send an email", color: "#3b82f6", icon: "✉" },
  teams: { title: "Teams message", description: "Post a message to a Teams channel", color: "#6264a7", icon: "T" },
  discord: {
    title: "Discord message",
    description: "Post a message to a Discord channel",
    color: "#5865f2",
    icon: "◈",
  },
  slack: { title: "Slack message", description: "Post a message to a Slack channel", color: "#a855f7", icon: "#" },
  git: { title: "Git", description: "Read or write GitHub and GitLab", color: "#f97316", icon: "⎇" },
  rss: { title: "RSS feed", description: "Read the newest items of a feed", color: "#fb923c", icon: "◉" },
  browser: { title: "Browser", description: "Open a page in a real browser", color: "#06b6d4", icon: "◎" },
  code: { title: "Code", description: "Run a JavaScript snippet", color: "#64748b", icon: "</>" },
  template: { title: "Template", description: "Reshape text with placeholders", color: "#8b5cf6", icon: "{ }" },
  approval: { title: "Approval", description: "Wait for a person to approve", color: "#f43f5e", icon: "✋" },
  switch: { title: "Switch", description: "Branch on one of several values", color: "#0ea5e9", icon: "⑃" },
  condition: { title: "If", description: "Branch on the input's content", color: "#10b981", icon: "⑂" },
  split: { title: "Split", description: "Turn text into a list of items", color: "#ec4899", icon: "☰" },
  json: { title: "JSON", description: "Pick a field from JSON", color: "#14b8a6", icon: "{·}" },
  filter: { title: "Filter", description: "Keep the list items that match", color: "#22c55e", icon: "⧩" },
  merge: { title: "Merge", description: "Combine several inputs into one", color: "#eab308", icon: "⋈" },
  wait: { title: "Wait", description: "Pause before passing the input on", color: "#a3a3a3", icon: "⏱" },
  output: { title: "Output", description: "Collects the final result", color: "#64748b", icon: "■" },
};
