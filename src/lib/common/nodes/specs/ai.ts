// The kinds that ask a model.
import {
  MAX_AGENT_REQUESTS,
  MAX_REQUESTS_PER_SECOND,
  MAX_AGENT_TURNS,
  MAX_TOKENS_LIMIT,
  OTHER_CATEGORY,
} from "#lib/common/constants";
import { checkJsonSchema } from "#lib/common/json.ts";
import { linesOf, namesOf } from "#lib/common/lists.ts";
import type { SpecsOf } from "#lib/common/nodes/specs/types.ts";
import type {
  AgentConfig,
  ClassifyConfig,
  ClaudeConfig,
  EmbeddingsConfig,
  Report,
} from "#lib/common/types";
import {
  wholeNumberInRange,
  required,
  secretName,
  templated,
} from "#lib/common/validation/setting-checks.ts";

function checkClassify(
  config: ClassifyConfig,
  at: Report,
): void {
  required(config.text, "Enter what to classify.", at);
  if (config.categories.length === 0) {
    at("error", "Add at least one category.");
  }

  const seen = new Set<string>();
  for (const name of config.categories) {
    const key = name.trim().toLowerCase();
    if (!key) {
      at("error", "A category is empty.");
    } else if (key === OTHER_CATEGORY) {
      at("error", `"${OTHER_CATEGORY}" is added for you; remove it from the list.`);
    } else if (seen.has(key)) {
      at("error", `The category "${name}" is listed twice.`);
    }

    seen.add(key);
  }
}

const AGENT_METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE"];

/** Checks the limits on what an Agent's HTTP and page tools may call. */
function checkAgentLimits(
  config: AgentConfig,
  at: Report,
): void {
  const isHost = (host: string) =>
    templated(host) || /^(?:\*\.)?(?:[\w-]+(?:\.[\w-]+)*|[0-9a-f]*:[0-9a-f:]+)(?::\d+)?$/i.test(host);
  const wrong = linesOf(config.allowedHosts).find((host) => !isHost(host));
  if (wrong) {
    at("error", `"${wrong}" isn't a host. Enter names such as shop.example.com, localhost:3000 or *.example.com.`);
  }

  const method = namesOf(config.allowedMethods).find((name) => !AGENT_METHODS.includes(name.toUpperCase()));
  if (method) {
    at("error", `"${method}" isn't a method the agent has. Choose from ${AGENT_METHODS.join(", ")}.`);
  }

  if (!wholeNumberInRange(config.maxRequests, 0, MAX_AGENT_REQUESTS)) {
    at("error", `Allow between 0 (no limit) and ${MAX_AGENT_REQUESTS} requests.`);
  }

  if (!wholeNumberInRange(config.requestsPerSecond, 0, MAX_REQUESTS_PER_SECOND)) {
    at("error", `Allow between 0 (no limit) and ${MAX_REQUESTS_PER_SECOND} requests per second.`);
  }

  for (const account of namesOf(config.accounts)) {
    secretName("account", account, at);
  }

  if (config.accounts.trim() && !config.allowedHosts.trim()) {
    at("error", "Test accounts need allowed hosts, so their sign-in isn't sent anywhere else.");
  }

  if (
    config.allowedHosts.trim() &&
    (config.webSearch || config.webFetch || config.gitTool || config.mcpServers.length)
  ) {
    at("warning", "The allowed hosts don't limit web search, web fetch, the Git tool or MCP servers.");
  }
}

function checkAgent(
  config: AgentConfig,
  at: Report,
): void {
  required(config.task, "Enter the task.", at);

  if (!wholeNumberInRange(config.maxTurns, 1, MAX_AGENT_TURNS)) {
    at("error", `Allow between 1 and ${MAX_AGENT_TURNS} turns.`);
  }

  if (!wholeNumberInRange(config.maxTokens, 1, MAX_TOKENS_LIMIT)) {
    at("error", `Max tokens must be a whole number from 1 to ${MAX_TOKENS_LIMIT.toLocaleString("en")}.`);
  }

  if (
    !config.httpTool &&
    !config.pageTool &&
    !config.gitTool &&
    !config.webSearch &&
    !config.webFetch &&
    !config.mcpServers.length &&
    !config.workspace.trim()
  ) {
    at("warning", "No tools are switched on, so a Claude node would do the same.");
  }

  if (config.gitTool && config.phabricatorUrl.trim()) {
    if (!/^https?:\/\//i.test(config.phabricatorUrl.trim())) {
      at("error", "The Phabricator server's address must start with http:// or https://.");
    }

    required(config.phabricatorTokenSecret, "Phabricator needs a token secret (a Conduit API token).", at);
  }

  if (config.commitMessage.trim() && !config.workspace.trim()) {
    at("error", "A commit message needs a repository: enter the output of the node that prepared it.");
  }

  if (config.commitMessage.trim() && !config.editFiles) {
    at("error", "A commit message needs an agent that may change files.");
  }

  checkAgentLimits(config, at);

  for (const secret of [config.gitTokenSecret, config.phabricatorTokenSecret]) {
    if (secret) {
      secretName("token", secret, at);
    }
  }
}

function checkClaude(
  config: ClaudeConfig,
  at: Report,
): void {
  required(config.prompt, "The prompt is empty.", at);

  if (!wholeNumberInRange(config.maxTokens, 1, MAX_TOKENS_LIMIT)) {
    at("error", `Max tokens must be a whole number from 1 to ${MAX_TOKENS_LIMIT.toLocaleString("en")}.`);
  }

  if (config.outputFormat === "json") {
    if (!config.jsonSchema.trim()) {
      at("error", "JSON output needs a JSON schema.");
    } else {
      for (const problem of checkJsonSchema(config.jsonSchema).problems) {
        at("error", problem);
      }
    }
  }
}

function checkEmbeddings(
  config: EmbeddingsConfig,
  at: Report,
): void {
  if (!config.provider.trim()) {
    at("error", "Choose a provider that makes embeddings: an OpenAI-compatible API or Gemini (Settings › Providers).");
  }

  required(config.query, "Enter the query to compare the items with.", at);
  required(config.items, "Enter the items: a JSON list, or one per line.", at);

  if (!wholeNumberInRange(config.topK, 1, 100)) {
    at("error", "Output between 1 and 100 items.");
  }
}

export const aiSpecs: SpecsOf<"claude" | "agent" | "classify" | "embeddings"> = {
  claude: {
    hasModel: true,
    canRetry: true,
    canRunPerItem: true,
    templated: ["prompt", "system", "model"],
    choices: { effort: ["low", "medium", "high", "xhigh", "max"], outputFormat: ["text", "json"] },
    check: checkClaude,
  },
  agent: {
    hasModel: true,
    canRunPerItem: true,
    templated: ["task", "system", "model", "workspace", "commitMessage", "allowedHosts", "excludedPaths"],
    choices: { effort: ["low", "medium", "high", "xhigh", "max"] },
    check: checkAgent,
  },
  classify: {
    hasModel: true,
    needsInput: true,
    templated: ["text", "instructions", "model"],
    choices: { effort: ["low", "medium", "high", "xhigh", "max"] },
    check: checkClassify,
  },
  embeddings: {
    templated: ["query", "items"],
    check: checkEmbeddings,
  },
};
