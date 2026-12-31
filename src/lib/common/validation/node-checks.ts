import { inputNodes, referencedInputNames, referencedNodeIds, upstreamOf } from "#lib/common/graph.ts";
import { branchesOf, ERROR_BRANCH, hasErrorBranch, OTHER_CATEGORY } from "#lib/common/branches.ts";
import { checkJsonSchema } from "#lib/common/json.ts";
import type {
  AgentConfig,
  ApprovalConfig,
  AwsConfig,
  AzureConfig,
  BrowserConfig,
  CallConfig,
  ClassifyConfig,
  ClaudeConfig,
  CodeConfig,
  ConditionConfig,
  CsvConfig,
  DatabaseConfig,
  DateTimeConfig,
  DiscordConfig,
  EmailConfig,
  EmbeddingsConfig,
  ExtractConfig,
  FacebookConfig,
  FileConfig,
  FilterConfig,
  GcpConfig,
  GitConfig,
  HttpConfig,
  InstagramConfig,
  LimitConfig,
  LinkedInConfig,
  McpConfig,
  MessengerConfig,
  RedditConfig,
  RssConfig,
  SlackConfig,
  SplitConfig,
  SwitchConfig,
  TeamsConfig,
  TelegramConfig,
  TikTokConfig,
  ViberConfig,
  WaitConfig,
  WhatsAppConfig,
  Workflow,
  WorkflowNode,
  XConfig,
} from "#lib/common/types.ts";
import type { Issue } from "#lib/common/validation.ts";
import { SECRET_NAME } from "#lib/common/secret-name.ts";
import {
  MAX_AGENT_TURNS,
  MAX_APPROVAL_MINUTES,
  MAX_CODE_SECONDS,
  MAX_DB_ROWS,
  MAX_FEED_ITEMS,
  MAX_RETRIES,
  MAX_TIMEOUT_SECONDS,
  MAX_TOKENS_LIMIT,
  MAX_WAIT_SECONDS,
} from "#lib/common/validation/limits.ts";
import { templatedText } from "#lib/common/validation/templated-text.ts";
import {
  MESSENGER_TEXT_LIMIT,
  teamsChannel,
  teamsChat,
  teamsMessage,
  TELEGRAM_CHAT,
  TELEGRAM_TEXT_LIMIT,
  VIBER_BROADCAST_LIMIT,
  VIBER_SENDER_LIMIT,
  VIBER_TEXT_LIMIT,
  viberReceivers,
  WHATSAPP_TEXT_LIMIT,
  whatsappNumber,
} from "#lib/common/messaging.ts";

/** Instagram's caption length limit. */
const IG_CAPTION_LIMIT = 2200;

/** TikTok's limit on a video's title, which it shows as the caption. */
const TIKTOK_CAPTION_LIMIT = 2200;

/** Reddit's limit on a post's title. */
const REDDIT_TITLE_LIMIT = 300;

/** LinkedIn's limit on a post's text. */
const LINKEDIN_POST_LIMIT = 3000;

/** X's post length limit without Premium. */
const X_POST_LIMIT = 280;

// The names cloud services and networks accept.

/** An AWS region, such as us-east-1 or us-gov-west-1. */
const AWS_REGION = /^[a-z]{2}(-[a-z]+)+-\d$/;
const S3_BUCKET = /^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/;

/** An SQS queue's URL: any host, then the account's number and the queue's name. */
const SQS_QUEUE_URL = /^https?:\/\/\S+\/\d+\/[\w.-]+$/;

/** An address to use instead of the cloud's own, such as a local test server's. */
const CLOUD_ENDPOINT = /^https?:\/\/[^\s/]+(\/\S*)?$/;
const GCS_BUCKET = /^[a-z0-9][a-z0-9._-]{1,220}[a-z0-9]$/;

/** A Pub/Sub topic's name, alone or as projects/<project>/topics/<name>. */
const PUBSUB_TOPIC = /^(projects\/[a-z][a-z0-9-]{4,28}[a-z0-9]\/topics\/)?[A-Za-z][\w.~+%-]{2,254}$/;

/** A blob container's name (no double dashes), or $root. */
const AZURE_CONTAINER = /^(\$root|[a-z0-9](?!.*--)[a-z0-9-]{1,61}[a-z0-9])$/;
const SERVICE_BUS_QUEUE = /^[A-Za-z0-9][\w./-]{0,259}$/;
const SUBREDDIT = /^\w{2,21}$/;

/** A company page's id: the number, or its full urn:li:organization:… form. */
const LINKEDIN_ORGANIZATION = /^(urn:li:organization:)?\d+$/;

/** A WhatsApp template's language, such as en or en_US. */
const TEMPLATE_LANGUAGE = /^[a-z]{2,3}(_[A-Z]{2})?$/;

type NodesAndEdges = Pick<Workflow, "nodes" | "edges">;

/** Reports one problem on the node being checked. */
export type Report = (severity: Issue["severity"], message: string) => void;

function checkRetries(node: WorkflowNode, at: Report): void {
  const { data } = node;
  if (data.kind === "claude" || data.kind === "http" || data.kind === "browser") {
    const { retries, timeoutSeconds } = data.config;
    if (!Number.isInteger(retries) || retries < 0 || retries > MAX_RETRIES) {
      at("error", `Retries must be a whole number from 0 to ${MAX_RETRIES}.`);
    }

    if (!Number.isFinite(timeoutSeconds) || timeoutSeconds < 0 || timeoutSeconds > MAX_TIMEOUT_SECONDS) {
      at("error", `Timeout must be from 0 to ${MAX_TIMEOUT_SECONDS} seconds.`);
    }
  }
}

function checkConnections(node: WorkflowNode, workflow: NodesAndEdges, at: Report): void {
  const { data } = node;
  const hasInput = workflow.edges.some((e) => e.target === node.id);

  if (data.kind !== "trigger" && !hasInput) {
    at(
      ["output", "condition", "switch", "classify"].includes(data.kind) ? "error" : "warning",
      "Nothing is connected to this node's input, so it runs with empty input.",
    );
  }

  // Connections from a branching node must start at one of its current branches, for example after a
  // Switch case was renamed or removed.
  const branches = branchesOf(data);
  const allOutgoing = workflow.edges.filter((e) => e.source === node.id);
  const errorEdges = allOutgoing.filter((e) => e.sourceHandle === ERROR_BRANCH);
  const outgoing = allOutgoing.filter((e) => e.sourceHandle !== ERROR_BRANCH);

  if (hasErrorBranch(data)) {
    if (errorEdges.length === 0) at("warning", "The error branch isn't connected, so a failure here ends this path.");
  } else if (errorEdges.length > 0) {
    at("error", "A connection starts from the error branch, which is switched off. Switch it on or remove it.");
  }

  if (branches) {
    const ids = new Set(branches.map((b) => b.id));
    if (outgoing.some((e) => !e.sourceHandle || !ids.has(e.sourceHandle))) {
      at("error", "A connection starts from a branch that no longer exists. Reconnect it to one of the branches.");
    }

    if (data.kind !== "condition" && outgoing.length === 0) {
      at("warning", "None of the branches is connected.");
    }
  }
}

function checkItemPlaceholders(node: WorkflowNode, at: Report): void {
  const { data } = node;
  // {{item}} only means something when the node runs once per list item.
  const perItem = Boolean((data.config as { forEach?: boolean }).forEach);
  const usesItem = templatedText(node).some((t) => /\{\{\s*(item|index)\s*\}\}/.test(t));
  if (perItem && !usesItem) {
    at("warning", "Runs once per item but never uses {{item}}, so every item gets the same request.");
  }

  if (!perItem && usesItem) {
    at("warning", '{{item}} and {{index}} are only filled in when "Run once per item" is on.');
  }
}

function checkReferences({
  node,
  workflow,
  ids,
  at,
}: {
  node: WorkflowNode;
  workflow: NodesAndEdges;
  ids: Set<string>;
  at: Report;
}): void {
  // Placeholders must point at nodes that run earlier.
  const upstream = upstreamOf(workflow, node.id);
  // {{inputs.<name>}} must name a node connected straight into this one, by its name or id.
  const inputs = inputNodes(workflow, node.id);
  const reported = new Set<string>();
  for (const text of templatedText(node)) {
    for (const ref of referencedNodeIds(text)) {
      if (!ids.has(ref)) {
        at("error", `{{node.${ref}}} refers to a node that doesn't exist.`);
      } else if (!upstream.has(ref)) {
        at("error", `{{node.${ref}}} refers to a node that doesn't run before this one.`);
      }
    }
    for (const name of referencedInputNames(text)) {
      const key = name.toLowerCase();
      if (reported.has(key)) continue;

      reported.add(key);
      const byName = inputs.filter((n) => n.data.label.trim().toLowerCase() === key);
      const byId = inputs.filter((n) => n.id.toLowerCase() === key);
      if (!byName.length && !byId.length) {
        at(
          "error",
          inputs.length
            ? `{{inputs.${name}}}: no connected node is named "${name}". Connected: ${inputs.map((n) => `"${n.data.label}"`).join(", ")}.`
            : `{{inputs.${name}}}: nothing is connected to this node.`,
        );
      } else if (byName.length > 1) {
        at(
          "warning",
          `{{inputs.${name}}}: ${byName.length} connected nodes are named "${name}"; rename one, or use its id.`,
        );
      }
    }
  }
}

/**
 * Checks that apply to every node: its connections, retry and timeout settings, and the placeholders in its
 * text fields. `ids` holds every node id in the workflow.
 */
export function checkNodeWiring({
  node,
  workflow,
  ids,
  at,
}: {
  node: WorkflowNode;
  workflow: NodesAndEdges;
  ids: Set<string>;
  at: Report;
}): void {
  checkRetries(node, at);
  checkConnections(node, workflow, at);
  checkItemPlaceholders(node, at);

  // Secrets are only filled in where they go to the called service, never into prompts or outputs.
  if (node.data.kind !== "http" && templatedText(node).some((t) => /\{\{\s*secret\./.test(t))) {
    at("error", "{{secret.…}} only works in HTTP request nodes.");
  }

  checkReferences({ node, workflow, ids, at });
}

/** What to enter when a Git action needs a number and has none. */
function missingNumberMessage(provider: GitConfig["provider"], action: GitConfig["action"]): string {
  const issue = action === "comment";
  if (provider === "phabricator") {
    return issue ? "Enter the task or revision (T12 or D34)." : "Enter the revision (D34).";
  }
  return issue ? "Enter the issue number." : "Enter the pull request number.";
}

function checkCall(config: CallConfig, at: Report): void {
  if (!config.workflowId.trim()) at("error", "Choose the workflow to call.");
}

function checkClassify(config: ClassifyConfig, at: Report): void {
  if (!config.text.trim()) at("error", "Enter what to classify.");
  if (config.categories.length === 0) at("error", "Add at least one category.");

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

function checkAgent(config: AgentConfig, at: Report): void {
  if (!config.task.trim()) at("error", "Enter the task.");

  if (!Number.isInteger(config.maxTurns) || config.maxTurns < 1 || config.maxTurns > MAX_AGENT_TURNS) {
    at("error", `Allow between 1 and ${MAX_AGENT_TURNS} turns.`);
  }

  if (!Number.isInteger(config.maxTokens) || config.maxTokens < 1 || config.maxTokens > MAX_TOKENS_LIMIT) {
    at("error", `Max tokens must be a whole number from 1 to ${MAX_TOKENS_LIMIT.toLocaleString("en")}.`);
  }

  if (
    !config.httpTool &&
    !config.pageTool &&
    !config.gitTool &&
    !config.webSearch &&
    !config.webFetch &&
    !config.mcpServers.length
  ) {
    at("warning", "No tools are switched on, so a Claude node would do the same.");
  }

  if (config.gitTool && config.phabricatorUrl.trim()) {
    if (!/^https?:\/\//i.test(config.phabricatorUrl.trim())) {
      at("error", "The Phabricator server's address must start with http:// or https://.");
    }
    if (!config.phabricatorTokenSecret.trim()) at("error", "Phabricator needs a token secret (a Conduit API token).");
  }

  for (const secret of [config.gitTokenSecret, config.phabricatorTokenSecret]) {
    if (secret && !SECRET_NAME.test(secret)) {
      at("error", "The token secret name may only contain letters, digits and _.");
    }
  }
}

function checkClaude(config: ClaudeConfig, at: Report): void {
  if (!config.prompt.trim()) at("error", "The prompt is empty.");

  if (!Number.isInteger(config.maxTokens) || config.maxTokens < 1 || config.maxTokens > MAX_TOKENS_LIMIT) {
    at("error", `Max tokens must be a whole number from 1 to ${MAX_TOKENS_LIMIT.toLocaleString("en")}.`);
  }

  if (config.outputFormat === "json") {
    if (!config.jsonSchema.trim()) {
      at("error", "JSON output needs a JSON schema.");
    } else {
      for (const problem of checkJsonSchema(config.jsonSchema).problems) at("error", problem);
    }
  }
}

function checkHttp(config: HttpConfig, at: Report): void {
  const url = config.url.trim();
  if (!/^https?:\/\/\S+/i.test(url) && !url.startsWith("{{")) {
    at("error", "The URL must start with http:// or https://.");
  }

  // Headers with placeholders can only be checked once the run fills them in.
  if (config.headers.trim() && !config.headers.includes("{{")) {
    try {
      const parsed = JSON.parse(config.headers);
      if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) throw new Error();
    } catch {
      at("error", 'Headers must be a JSON object, for example {"Accept": "application/json"}.');
    }
  }
}

function checkEmail(config: EmailConfig, at: Report): void {
  if (!config.to.trim()) at("error", "Enter at least one recipient.");
  if (!config.subject.trim()) at("error", "Enter a subject.");
  if (!config.body.trim()) at("error", "Enter the message.");

  if (!SECRET_NAME.test(config.smtpSecret)) {
    at("error", "The SMTP secret name may only contain letters, digits and _.");
  }
}

function checkTeams(config: TeamsConfig, at: Report): void {
  if (config.via === "webhook") {
    if (!config.text.trim()) at("error", "Enter the message.");
    if (!SECRET_NAME.test(config.webhookSecret)) {
      at("error", "The webhook secret name may only contain letters, digits and _.");
    }
    return;
  }

  if (!config.account) at("error", "Choose the Microsoft account to use (connect one under Settings).");
  const fixed = (text: string) => text.trim() && !text.includes("{{");
  const message = config.action === "reply" && fixed(config.message) ? teamsMessage(config.message) : null;
  if (config.action === "reply") {
    if (!config.message.trim()) {
      at("error", "Enter the link of the message to reply to.");
    } else if (fixed(config.message) && !message) {
      at("error", "The message must be its link (its ⋯ menu › Copy link) or its id.");
    }
  }

  if (
    config.action === "channel" ||
    config.action === "read-channel" ||
    (config.action === "reply" && !message?.channel)
  ) {
    if (!config.channel.trim()) {
      at("error", "Enter the channel's link (its ⋯ menu › Get link to channel).");
    } else if (fixed(config.channel) && !teamsChannel(config.channel)) {
      at("error", "The channel must be its link (its ⋯ menu › Get link to channel).");
    }
  }

  if (config.action === "chat" || config.action === "read-chat") {
    if (!config.chat.trim()) {
      at("error", "Enter the chat's link or id (list the account's chats to find it).");
    } else if (fixed(config.chat) && !teamsChat(config.chat)) {
      at("error", "The chat must be its link or its id (19:…).");
    }
  }

  if (config.action === "channel" || config.action === "reply" || config.action === "chat") {
    if (!config.text.trim()) at("error", "Enter the message.");
  }

  if (
    (config.action === "read-channel" || config.action === "read-chat") &&
    (!Number.isInteger(config.limit) || config.limit < 1 || config.limit > 50)
  ) {
    at("error", "Read between 1 and 50 messages.");
  }
}

function checkDiscord(config: DiscordConfig, at: Report): void {
  if (!config.text.trim()) at("error", "Enter the message.");
  if (!SECRET_NAME.test(config.webhookSecret)) {
    at("error", "The webhook secret name may only contain letters, digits and _.");
  }
}

function checkSlack(config: SlackConfig, at: Report): void {
  if (!config.text.trim()) at("error", "Enter the message.");
  if (!SECRET_NAME.test(config.webhookSecret)) {
    at("error", "The webhook secret name may only contain letters, digits and _.");
  }
}

const filled = (value: string) => value.trim() !== "";
const templated = (value: string) => value.includes("{{");

/** What Phabricator needs, or can't do, that GitHub and GitLab can. */
function checkPhabricator(config: GitConfig, at: Report): void {
  if (!filled(config.baseUrl)) at("error", "Enter the Phabricator server's address.");
  if (config.action === "get-file") at("error", "Reading a file isn't available for Phabricator.");

  if (config.action === "comment-pr") {
    at("error", 'On Phabricator, use "Comment on a task or revision" with the revision (D34).');
  }

  if (config.action === "merge-pr") {
    at("error", "Phabricator revisions are landed from a working copy (arc land), not through its API.");
  }

  if (config.action === "create-pr") {
    if (!filled(config.diff)) at("error", "Enter the diff to make the revision from, such as {{input}}.");
    if (!filled(config.title)) at("error", "Enter the revision title.");
    if (!filled(config.testPlan)) at("warning", "Most Phabricator servers require a test plan.");

    if (filled(config.repo) && !templated(config.repo) && !config.repo.trim().startsWith("PHID-REPO-")) {
      at("error", "The repository must be a PHID (PHID-REPO-…), or empty.");
    }
  }

  if (config.action === "update-pr" && filled(config.targetBranch)) {
    at("error", "Phabricator revisions have no target branch to change.");
  }

  if (!filled(config.tokenSecret)) at("error", "Phabricator needs a token secret (a Conduit API token).");
  const n = config.number.trim();
  if (n && !templated(n)) {
    if (config.action === "comment" && !/^[TD]\d+$/i.test(n)) {
      at("error", "Enter the task or revision as T12 or D34.");
    } else if ((config.action === "get-pr" || config.action === "update-pr") && !/^D?\d+$/i.test(n)) {
      at("error", "Enter the revision as D34.");
    }
  }
}

/** Checks a new pull request on GitHub or GitLab; Phabricator makes revisions from a diff instead. */
function checkNewPullRequest(config: GitConfig, at: Report): void {
  if (!filled(config.sourceBranch)) at("error", "Enter the branch with the changes.");
  if (!filled(config.title)) at("error", "Enter the pull request title.");

  if (
    filled(config.sourceBranch) &&
    config.sourceBranch.trim() === config.targetBranch.trim() &&
    !templated(config.sourceBranch)
  ) {
    at("error", "The branch with the changes and the target branch must differ.");
  }
}

function checkGit(config: GitConfig, at: Report): void {
  const phab = config.provider === "phabricator";
  if (phab) {
    checkPhabricator(config, at);
  } else if (!filled(config.repo)) {
    at(
      "error",
      config.provider === "github" ? "Enter the repository as owner/name." : "Enter the project as group/name.",
    );
  }

  if (config.action === "get-file" && !phab && !filled(config.path)) at("error", "Enter the file path.");

  if (["get-pr", "comment", "comment-pr", "update-pr", "merge-pr"].includes(config.action) && !filled(config.number)) {
    at("error", missingNumberMessage(config.provider, config.action));
  }

  if (config.action === "create-issue" && !filled(config.title)) at("error", "Enter the issue title.");

  if ((config.action === "comment" || config.action === "comment-pr") && !filled(config.body)) {
    at("error", "Enter the comment.");
  }

  if (config.action === "merge-pr" && config.provider === "gitlab" && config.mergeMethod === "rebase") {
    at("error", "GitLab can't rebase while merging; the project's merge method decides that. Pick merge or squash.");
  }

  if (config.action === "create-pr" && !phab) checkNewPullRequest(config, at);

  if (
    config.action === "update-pr" &&
    !filled(config.title) &&
    !filled(config.body) &&
    !filled(config.targetBranch) &&
    !config.state
  ) {
    at("error", "Enter at least one change: a new title, description, target branch, or close or reopen.");
  }

  const writes = ["create-issue", "comment", "comment-pr", "create-pr", "update-pr", "merge-pr"];
  if (writes.includes(config.action) && !phab && !filled(config.tokenSecret)) {
    at("error", "Changing things on the server needs a token secret.");
  }

  if (config.tokenSecret && !SECRET_NAME.test(config.tokenSecret)) {
    at("error", "The token secret name may only contain letters, digits and _.");
  }

  if (
    config.baseUrl.trim() &&
    !/^https?:\/\//i.test(config.baseUrl.trim()) &&
    !config.baseUrl.trim().startsWith("{{")
  ) {
    at("error", "The API URL must start with http:// or https://.");
  }
}

function checkMcp(config: McpConfig, at: Report): void {
  if (!config.server.trim()) {
    at("error", "Pick an MCP server.");
  } else if (config.action === "tool" && !config.tool.trim()) {
    at("error", "Pick a tool.");
  } else if (config.action === "resource" && !config.uri.trim()) {
    at("error", "Pick a resource or enter its URI.");
  } else if (config.action === "prompt" && !config.prompt.trim()) {
    at("error", "Pick a prompt.");
  }

  if (config.action !== "resource") {
    try {
      const args: unknown = JSON.parse(config.arguments.trim() || "{}");
      if (typeof args !== "object" || args === null || Array.isArray(args)) {
        at("error", "The arguments must be a JSON object, such as {}.");
      }
    } catch {
      at("error", 'The arguments aren\'t valid JSON. Put placeholders inside quotes: "{{input}}".');
    }
  }

  if (!Number.isInteger(config.timeoutSeconds) || config.timeoutSeconds < 0 || config.timeoutSeconds > 3600) {
    at("error", "Set a time limit between 0 and 3600 seconds (0 for the default).");
  }
}

function checkRss(config: RssConfig, at: Report): void {
  const url = config.url.trim();
  if (!/^https?:\/\/\S+/i.test(url) && !url.startsWith("{{")) {
    at("error", "The feed URL must start with http:// or https://.");
  }

  if (!Number.isInteger(config.limit) || config.limit < 1 || config.limit > MAX_FEED_ITEMS) {
    at("error", `Keep between 1 and ${MAX_FEED_ITEMS} items.`);
  }
}

function checkBrowser(config: BrowserConfig, at: Report): void {
  const url = config.url.trim();
  if (!/^https?:\/\/\S+/i.test(url) && !url.startsWith("{{")) {
    at("error", "The URL must start with http:// or https://.");
  }
  if (config.action === "selector" && !config.selector.trim()) at("error", "Enter a CSS selector.");
}

function checkMerge(node: WorkflowNode, workflow: NodesAndEdges, at: Report): void {
  if (workflow.edges.filter((e) => e.target === node.id).length === 1) {
    at("warning", "Only one input is connected; Merge is for combining several.");
  }
}

function checkWait(config: WaitConfig, at: Report): void {
  const { seconds } = config;
  if (!Number.isFinite(seconds) || seconds < 0 || seconds > MAX_WAIT_SECONDS) {
    at("error", `Wait between 0 and ${MAX_WAIT_SECONDS} seconds.`);
  }
}

function checkCode(config: CodeConfig, at: Report): void {
  if (!config.code.trim()) at("error", "Write some code.");
  if (
    !Number.isFinite(config.timeoutSeconds) ||
    config.timeoutSeconds < 1 ||
    config.timeoutSeconds > MAX_CODE_SECONDS
  ) {
    at("error", `The time limit must be from 1 to ${MAX_CODE_SECONDS} seconds.`);
  }
}

function checkExtract(config: ExtractConfig, at: Report): void {
  if (config.pattern === "custom") {
    if (!config.regex) {
      at("error", "Enter the regular expression.");
    } else {
      try {
        new RegExp(config.regex);
      } catch {
        at("error", "The regular expression is not valid.");
      }
    }
  }
}

function checkLimit(config: LimitConfig, at: Report): void {
  if (!Number.isInteger(config.take) || config.take < 1) at("error", "Keep at least 1 item.");
  if (!Number.isInteger(config.skip) || config.skip < 0) at("error", "Skip must be a whole number, 0 or more.");
}

function checkDatabase(config: DatabaseConfig, at: Report): void {
  if (!config.query.trim()) at("error", "Enter the SQL query.");

  if (/\{\{/.test(config.query)) {
    at(
      "error",
      "Don't put placeholders in the SQL; use $1, $2… (Postgres) or ? (SQLite) and list the values under Parameters.",
    );
  }

  if (!Number.isInteger(config.maxRows) || config.maxRows < 1 || config.maxRows > MAX_DB_ROWS) {
    at("error", `Return between 1 and ${MAX_DB_ROWS} rows.`);
  }

  if (config.engine === "sqlite" && !config.sqlitePath.trim()) {
    at("error", "Enter the SQLite file, inside the files folder.");
  }

  if (config.engine === "postgres" && !SECRET_NAME.test(config.connectionSecret)) {
    at("error", "The connection secret name may only contain letters, digits and _.");
  }
}

function checkAws(config: AwsConfig, at: Report): void {
  if (!AWS_REGION.test(config.region.trim())) at("error", "Enter the region, such as us-east-1.");
  const keySecrets = [
    ["access key", config.accessKeySecret],
    ["secret key", config.secretKeySecret],
  ];
  for (const [label, name] of keySecrets) {
    if (!SECRET_NAME.test(name)) {
      at("error", `The ${label} secret name may only contain letters, digits and _.`);
    }
  }

  if (config.sessionTokenSecret && !SECRET_NAME.test(config.sessionTokenSecret)) {
    at("error", "The session token secret name may only contain letters, digits and _.");
  }

  if (config.endpoint.trim() && !CLOUD_ENDPOINT.test(config.endpoint.trim())) {
    at("error", "The endpoint must be an http:// or https:// address.");
  }

  if (config.action.startsWith("s3-")) {
    if (!S3_BUCKET.test(config.bucket.trim())) {
      at("error", "Enter the bucket's name: 3 to 63 lowercase letters, digits, dots and dashes.");
    }

    if (config.action !== "s3-list" && !config.key.trim()) {
      at("error", "Enter the object's key, such as reports/today.csv.");
    }

    if (config.key.startsWith("/")) {
      at("warning", "S3 keys don't usually start with /; this one makes a folder with no name.");
    }
  }

  if (config.action === "lambda-invoke" && !config.functionName.trim()) {
    at("error", "Enter the function's name or ARN.");
  }

  if (config.action === "sqs-send") {
    if (!SQS_QUEUE_URL.test(config.queueUrl.trim())) {
      at("error", "Enter the queue's URL, such as https://sqs.us-east-1.amazonaws.com/123456789012/orders.");
    }
    if (!config.content.trim()) at("error", "Enter the message.");
  }
}

function checkGcp(config: GcpConfig, at: Report): void {
  if (!SECRET_NAME.test(config.keySecret)) {
    at("error", "The key secret name may only contain letters, digits and _.");
  }

  if (config.endpoint.trim() && !CLOUD_ENDPOINT.test(config.endpoint.trim())) {
    at("error", "The endpoint must be an http:// or https:// address.");
  }

  if (config.action.startsWith("gcs-")) {
    if (!GCS_BUCKET.test(config.bucket.trim())) {
      at("error", "Enter the bucket's name: lowercase letters, digits, dots, dashes and _.");
    }
    if (config.action !== "gcs-list" && !config.object.trim()) {
      at("error", "Enter the object's name, such as reports/today.csv.");
    }
  }

  if (config.action === "run-call" && !/^(https:\/\/|\{\{)/.test(config.url.trim())) {
    at("error", "Enter the service's https:// URL, such as https://report-abc123-uc.a.run.app/.");
  }

  if (config.action === "pubsub-publish") {
    if (!PUBSUB_TOPIC.test(config.topic.trim())) {
      at("error", "Enter the topic's name, or projects/<project>/topics/<name>.");
    }
    if (!config.content.trim()) at("error", "Enter the message.");
  }
}

function checkFacebook(config: FacebookConfig, at: Report): void {
  if (!config.account) {
    at("error", "Choose the Facebook account to use (connect one under Settings).");
  } else if (!config.page) {
    at("error", "Choose the Page.");
  }

  if (config.action === "post" && !config.message.trim() && !config.link.trim()) {
    at("error", "Enter the post's message or a link.");
  }

  if (config.action === "comments") {
    if (!config.postId.trim()) at("error", "Enter the post's id.");
    if (!Number.isInteger(config.limit) || config.limit < 1 || config.limit > 100) {
      at("error", "Read between 1 and 100 comments.");
    }
  }
}

function checkInstagram(config: InstagramConfig, at: Report): void {
  if (!config.account) {
    at("error", "Choose the Facebook account the Instagram account is linked through.");
  } else if (!config.page) {
    at("error", "Choose the Instagram account.");
  }
  if (config.action !== "comments") {
    const url = config.mediaUrl.trim();
    if (!url) {
      at("error", `Enter the ${config.action === "reel" ? "video" : "photo"}'s public address.`);
    } else if (!url.includes("{{") && !/^https:\/\/\S+$/.test(url)) {
      at("error", "Instagram fetches the file itself, so give a public https:// address.");
    }

    if ([...config.caption].length > IG_CAPTION_LIMIT) {
      at("error", `Captions can be at most ${IG_CAPTION_LIMIT} characters.`);
    }
  } else {
    if (!config.mediaId.trim()) at("error", "Enter the post's media id.");
    if (!Number.isInteger(config.limit) || config.limit < 1 || config.limit > 50) {
      at("error", "Read between 1 and 50 comments.");
    }
  }
}

function checkReddit(config: RedditConfig, at: Report): void {
  if (!config.account) at("error", "Choose the Reddit account to use (connect one under Settings).");
  const sub = config.subreddit.trim().replace(/^\/?r\//, "");
  if (config.action !== "comment" && !SUBREDDIT.test(sub)) {
    at("error", "Enter the subreddit's name, such as webdev.");
  }

  if (config.action === "post") {
    if (!config.title.trim()) {
      at("error", "Enter the post's title.");
    } else if (!config.title.includes("{{") && [...config.title].length > REDDIT_TITLE_LIMIT) {
      at("error", `Titles can be at most ${REDDIT_TITLE_LIMIT} characters.`);
    }
    if (config.kind === "link" && !config.url.trim()) at("error", "Enter the link's address.");
  }

  if (config.action === "comment") {
    if (!config.thingId.trim()) at("error", "Enter the post (t3_…) or comment (t1_…) to reply to.");
    if (!config.text.trim()) at("error", "Enter the comment.");
  }

  if (config.action === "new" && (!Number.isInteger(config.limit) || config.limit < 1 || config.limit > 100)) {
    at("error", "Read between 1 and 100 posts.");
  }
}

function checkLinkedIn(config: LinkedInConfig, at: Report): void {
  if (!config.account) at("error", "Choose the LinkedIn account to use (connect one under Settings).");

  if (!config.text.trim()) {
    at("error", "Enter the post's text.");
  } else if (!config.text.includes("{{") && [...config.text].length > LINKEDIN_POST_LIMIT) {
    at("error", `LinkedIn posts can be at most ${LINKEDIN_POST_LIMIT} characters.`);
  }

  if (config.author === "organization") {
    if (!LINKEDIN_ORGANIZATION.test(config.organizationId.trim())) {
      at("error", "Enter the company page's organization id (the number in its admin address).");
    }
    if (config.visibility === "CONNECTIONS") at("error", "Company page posts can only be public.");
  }
}

function checkTikTok(config: TikTokConfig, at: Report): void {
  if (!config.account) at("error", "Choose the TikTok account to use (connect one under Settings).");
  const url = config.videoUrl.trim();
  if (!url) {
    at("error", "Enter the video's public address.");
  } else if (!url.includes("{{") && !/^https:\/\/\S+$/.test(url)) {
    at("error", "TikTok fetches the video itself, so give a public https:// address.");
  }

  if (!config.title.includes("{{") && [...config.title].length > TIKTOK_CAPTION_LIMIT) {
    at("error", `Captions can be at most ${TIKTOK_CAPTION_LIMIT} characters.`);
  }

  if (config.privacy !== "SELF_ONLY") {
    at("warning", 'Until TikTok has reviewed the app, only "Only me" works; other choices are refused.');
  }
}

function checkWhatsApp(config: WhatsAppConfig, at: Report): void {
  if (!SECRET_NAME.test(config.tokenSecret)) {
    at("error", "The access token secret name may only contain letters, digits and _.");
  }

  if (!/^\d+$/.test(config.phoneNumberId.trim())) {
    at("error", "Enter the phone number id: a number from the app's WhatsApp › API setup page.");
  }

  const to = config.to.trim();
  if (!to) {
    at("error", "Enter the recipient's number.");
  } else if (!to.includes("{{") && !whatsappNumber(to)) {
    at("error", "Give the recipient's number with its country code, such as +44 7700 900123.");
  }

  if (config.mode === "template") {
    if (!config.template.trim()) at("error", "Enter the approved template's name.");
    if (!TEMPLATE_LANGUAGE.test(config.language.trim())) {
      at("error", "Enter the template's language code, such as en_US.");
    }
  } else if (!config.text.trim()) {
    at("error", "Enter the message.");
  } else if (!config.text.includes("{{") && [...config.text].length > WHATSAPP_TEXT_LIMIT) {
    at("error", `WhatsApp messages can be at most ${WHATSAPP_TEXT_LIMIT} characters.`);
  }
}

function checkMessenger(config: MessengerConfig, at: Report): void {
  if (!config.account) {
    at("error", "Choose the Facebook account to use (connect one under Settings).");
  } else if (!config.page) {
    at("error", "Choose the Page to send from.");
  }
  if (config.action === "send") {
    const recipient = config.recipient.trim();
    if (!recipient) {
      at("error", "Enter the person's id (list the Page's conversations to find it).");
    } else if (!recipient.includes("{{") && !/^\d+$/.test(recipient)) {
      at("error", "The person's id is a number: their id for this Page.");
    }

    if (!config.text.trim()) {
      at("error", "Enter the message.");
    } else if (!config.text.includes("{{") && [...config.text].length > MESSENGER_TEXT_LIMIT) {
      at("error", `Messenger messages can be at most ${MESSENGER_TEXT_LIMIT} characters.`);
    }
  } else if (!Number.isInteger(config.limit) || config.limit < 1 || config.limit > 100) {
    at("error", "List between 1 and 100 conversations.");
  }
}

function checkViber(config: ViberConfig, at: Report): void {
  if (!SECRET_NAME.test(config.tokenSecret)) {
    at("error", "The bot token secret name may only contain letters, digits and _.");
  }

  const receivers = viberReceivers(config.receivers);
  if (!receivers.length) {
    at("error", "Enter at least one receiver id.");
  } else if (!config.receivers.includes("{{") && receivers.length > VIBER_BROADCAST_LIMIT) {
    at("error", `Viber broadcasts reach at most ${VIBER_BROADCAST_LIMIT} people.`);
  }

  if (!config.text.trim()) {
    at("error", "Enter the message.");
  } else if (!config.text.includes("{{") && [...config.text].length > VIBER_TEXT_LIMIT) {
    at("error", `Viber messages can be at most ${VIBER_TEXT_LIMIT} characters.`);
  }

  const sender = config.senderName.trim();
  if (!sender || [...sender].length > VIBER_SENDER_LIMIT) {
    at("error", `Give the sender a name of 1 to ${VIBER_SENDER_LIMIT} characters.`);
  }
}

function checkEmbeddings(config: EmbeddingsConfig, at: Report): void {
  if (!config.provider.trim()) {
    at("error", "Choose a provider that makes embeddings: an OpenAI-compatible API or Gemini (Settings › Providers).");
  }

  if (!config.query.trim()) at("error", "Enter the query to compare the items with.");
  if (!config.items.trim()) at("error", "Enter the items: a JSON list, or one per line.");

  if (!Number.isInteger(config.topK) || config.topK < 1 || config.topK > 100) {
    at("error", "Output between 1 and 100 items.");
  }
}

function checkTelegram(config: TelegramConfig, at: Report): void {
  if (!SECRET_NAME.test(config.tokenSecret)) {
    at("error", "The bot token secret name may only contain letters, digits and _.");
  }
  if (config.action === "send") {
    const chat = config.chatId.trim();
    if (!chat) {
      at("error", 'Enter the chat\'s id (run the node with "Read recent messages" to find it).');
    } else if (!chat.includes("{{") && !TELEGRAM_CHAT.test(chat)) {
      at("error", "The chat must be its id (a number) or a public channel's @name.");
    }

    if (!config.text.trim()) {
      at("error", "Enter the message.");
    } else if (
      config.parseMode === "none" &&
      !config.text.includes("{{") &&
      [...config.text].length > TELEGRAM_TEXT_LIMIT
    ) {
      at("error", `Telegram messages can be at most ${TELEGRAM_TEXT_LIMIT} characters.`);
    }

    const reply = config.replyTo.trim();
    if (reply && !reply.includes("{{") && !/^\d+$/.test(reply)) {
      at("error", "The message to reply to must be its id.");
    }
  } else if (!Number.isInteger(config.limit) || config.limit < 1 || config.limit > 100) {
    at("error", "Read between 1 and 100 messages.");
  }
}

function checkX(config: XConfig, at: Report): void {
  if (!config.account) at("error", "Choose the X account to use (connect one under Settings).");

  if (config.action !== "mentions") {
    if (!config.text.trim()) {
      at("error", "Enter the post's text.");
    } else if (!config.text.includes("{{") && [...config.text].length > X_POST_LIMIT) {
      at("warning", `Posts over ${X_POST_LIMIT} characters need X Premium.`);
    }
  }

  if (config.action === "reply" && !config.replyTo.trim()) {
    at("error", "Enter the post to reply to (its id or address).");
  }

  if (
    config.action === "mentions" &&
    (!Number.isInteger(config.maxResults) || config.maxResults < 5 || config.maxResults > 100)
  ) {
    at("error", "Read between 5 and 100 mentions.");
  }
}

function checkAzure(config: AzureConfig, at: Report): void {
  const secretName = (label: string, name: string) => {
    if (!SECRET_NAME.test(name)) {
      at("error", `The ${label} secret name may only contain letters, digits and _.`);
    }
  };
  if (config.action.startsWith("blob-")) {
    secretName("storage", config.storageSecret);

    if (!AZURE_CONTAINER.test(config.container.trim())) {
      at("error", "Enter the container's name: 3 to 63 lowercase letters, digits and dashes.");
    }

    if (config.action !== "blob-list" && !config.blob.trim()) {
      at("error", "Enter the blob's name, such as reports/today.csv.");
    }
  }

  if (config.action === "function-call") {
    // http:// only on this machine, for trying a function locally.
    if (!/^(https:\/\/|http:\/\/(127\.0\.0\.1|localhost)[:/]|\{\{)/.test(config.url.trim())) {
      at("error", "Enter the function's https:// URL, such as https://my-app.azurewebsites.net/api/report.");
    }
    if (config.functionKeySecret) secretName("function key", config.functionKeySecret);
  }

  if (config.action === "servicebus-send") {
    secretName("Service Bus", config.serviceBusSecret);
    if (!SERVICE_BUS_QUEUE.test(config.queue.trim())) at("error", "Enter the queue's name.");
    if (!config.content.trim()) at("error", "Enter the message.");
  }
}

function checkFile(config: FileConfig, at: Report): void {
  const p = config.path.trim();
  if (config.action !== "list" && !p) at("error", "Enter the file path, such as reports/today.txt.");

  if (p.startsWith("/") || /^[a-z]:/i.test(p)) {
    at("error", "Use a path inside the files folder, not an absolute path.");
  }

  if (p.replace(/\\/g, "/").split("/").includes("..")) at("error", 'Paths may not contain "..".');
}

function checkDateTime(config: DateTimeConfig, at: Report): void {
  if (!Number.isInteger(config.shiftAmount)) at("error", "Shift by a whole number.");

  if (config.timeZone.trim()) {
    try {
      new Intl.DateTimeFormat("en", { timeZone: config.timeZone.trim() });
    } catch {
      at("error", `"${config.timeZone}" isn't a time zone. Use a name such as Europe/Oslo or America/New_York.`);
    }
  }

  try {
    new Intl.DateTimeFormat(config.locale.trim() || "en-US");
  } catch {
    at("error", `"${config.locale}" isn't a language code. Use one such as en-US or de-DE.`);
  }
}

function checkCsv(config: CsvConfig, at: Report): void {
  if (!config.delimiter) at("error", "Enter the separator, for example a comma.");
}

function checkSplit(config: SplitConfig, at: Report): void {
  if (config.mode === "separator" && !config.separator) at("error", "Enter the separator to split on.");
}

function checkApproval(config: ApprovalConfig, at: Report): void {
  if (!config.message.trim()) at("error", "Enter what to ask.");
  if (
    !Number.isFinite(config.timeoutMinutes) ||
    config.timeoutMinutes < 1 ||
    config.timeoutMinutes > MAX_APPROVAL_MINUTES
  ) {
    at("error", `Wait between 1 and ${MAX_APPROVAL_MINUTES} minutes.`);
  }
}

function checkSwitch(config: SwitchConfig, at: Report): void {
  if (config.cases.length === 0) at("error", "Add at least one case.");
  const seen = new Set<string>();
  for (const value of config.cases) {
    const key = config.caseSensitive ? value.trim() : value.trim().toLowerCase();
    if (seen.has(key)) at("error", `The case "${value}" is listed twice.`);
    seen.add(key);
  }
}

function checkCondition({
  node,
  config,
  workflow,
  at,
}: {
  node: WorkflowNode;
  config: FilterConfig | ConditionConfig;
  workflow: NodesAndEdges;
  at: Report;
}): void {
  if (config.mode === "regex") {
    try {
      new RegExp(config.value);
    } catch {
      at("error", "The regular expression is not valid.");
    }
  }

  if (config.mode === "field" && !config.field.trim()) {
    at("error", "Enter the JSON field to compare, for example urgency.");
  }

  if (!config.value) at("warning", "The value to compare against is empty.");

  if (!workflow.edges.some((e) => e.source === node.id)) {
    at(
      "warning",
      node.data.kind === "condition" ? "Neither branch is connected." : "The output isn't connected to anything.",
    );
  }
}

/** Checks the settings of one node, by kind. */
export function checkNodeSettings(node: WorkflowNode, workflow: NodesAndEdges, at: Report): void {
  const { data } = node;
  switch (data.kind) {
    case "call":
      return checkCall(data.config, at);
    case "classify":
      return checkClassify(data.config, at);
    case "agent":
      return checkAgent(data.config, at);
    case "claude":
      return checkClaude(data.config, at);
    case "http":
      return checkHttp(data.config, at);
    case "email":
      return checkEmail(data.config, at);
    case "teams":
      return checkTeams(data.config, at);
    case "discord":
      return checkDiscord(data.config, at);
    case "slack":
      return checkSlack(data.config, at);
    case "git":
      return checkGit(data.config, at);
    case "mcp":
      return checkMcp(data.config, at);
    case "rss":
      return checkRss(data.config, at);
    case "browser":
      return checkBrowser(data.config, at);
    case "merge":
      return checkMerge(node, workflow, at);
    case "wait":
      return checkWait(data.config, at);
    case "code":
      return checkCode(data.config, at);
    case "extract":
      return checkExtract(data.config, at);
    case "limit":
      return checkLimit(data.config, at);
    case "database":
      return checkDatabase(data.config, at);
    case "aws":
      return checkAws(data.config, at);
    case "gcp":
      return checkGcp(data.config, at);
    case "facebook":
      return checkFacebook(data.config, at);
    case "instagram":
      return checkInstagram(data.config, at);
    case "reddit":
      return checkReddit(data.config, at);
    case "linkedin":
      return checkLinkedIn(data.config, at);
    case "tiktok":
      return checkTikTok(data.config, at);
    case "whatsapp":
      return checkWhatsApp(data.config, at);
    case "messenger":
      return checkMessenger(data.config, at);
    case "viber":
      return checkViber(data.config, at);
    case "embeddings":
      return checkEmbeddings(data.config, at);
    case "telegram":
      return checkTelegram(data.config, at);
    case "x":
      return checkX(data.config, at);
    case "azure":
      return checkAzure(data.config, at);
    case "file":
      return checkFile(data.config, at);
    case "datetime":
      return checkDateTime(data.config, at);
    case "csv":
      return checkCsv(data.config, at);
    case "split":
      return checkSplit(data.config, at);
    case "approval":
      return checkApproval(data.config, at);
    case "switch":
      return checkSwitch(data.config, at);
    case "filter":
    case "condition":
      return checkCondition({ node, config: data.config, workflow, at });
  }
}
