import type { NodeConfigMap, NodeKind } from "#lib/types.ts";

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
    },
  },
  http: {
    label: "HTTP request",
    config: { method: "GET", url: "https://", headers: "{}", body: "", retries: 0, timeoutSeconds: 0 },
  },
  template: { label: "Template", config: { template: "{{input}}" } },
  condition: {
    label: "If",
    config: { mode: "contains", value: "", field: "", caseSensitive: false },
  },
  output: { label: "Output", config: { label: "Result" } },
};

export const NODE_META: Record<NodeKind, { title: string; description: string; color: string; icon: string }> = {
  trigger: { title: "Manual trigger", description: "Starts the workflow with an input", color: "#f59e0b", icon: "▶" },
  claude: { title: "Claude", description: "Ask Claude to process the input", color: "#d97757", icon: "✦" },
  http: { title: "HTTP request", description: "Call an external URL or API", color: "#3b82f6", icon: "⇄" },
  template: { title: "Template", description: "Reshape text with placeholders", color: "#8b5cf6", icon: "{ }" },
  condition: { title: "If", description: "Branch on the input's content", color: "#10b981", icon: "⑂" },
  output: { title: "Output", description: "Collects the final result", color: "#64748b", icon: "■" },
};
