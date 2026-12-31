import { inputNodes, referencedInputNames, referencedNodeIds, upstreamOf } from "#lib/common/graph.ts";
import { branchesOf, ERROR_BRANCH, hasErrorBranch, OTHER_CATEGORY } from "#lib/common/branches.ts";
import { checkJsonSchema } from "#lib/common/json.ts";
import type { GitConfig, Workflow, WorkflowNode } from "#lib/common/types.ts";
import type { Issue } from "#lib/common/validation.ts";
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

/** Reports one problem on the node being checked. */
export type Report = (severity: Issue["severity"], message: string) => void;

/**
 * Checks that apply to every node: its connections, retry and timeout settings, and the placeholders in its
 * text fields. `ids` holds every node id in the workflow.
 */
export function checkNodeWiring(
  node: WorkflowNode,
  workflow: Pick<Workflow, "nodes" | "edges">,
  ids: Set<string>,
  at: Report,
): void {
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

  // {{item}} only means something when the node runs once per list item.
  const perItem = Boolean((data.config as { forEach?: boolean }).forEach);
  const usesItem = templatedText(node).some((t) => /\{\{\s*(item|index)\s*\}\}/.test(t));
  if (perItem && !usesItem) {
    at("warning", "Runs once per item but never uses {{item}}, so every item gets the same request.");
  }
  if (!perItem && usesItem) {
    at("warning", '{{item}} and {{index}} are only filled in when "Run once per item" is on.');
  }

  // Secrets are only filled in where they go to the called service, never into prompts or outputs.
  if (data.kind !== "http" && templatedText(node).some((t) => /\{\{\s*secret\./.test(t))) {
    at("error", "{{secret.…}} only works in HTTP request nodes.");
  }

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

/** What to enter when a Git action needs a number and has none. */
function missingNumberMessage(provider: GitConfig["provider"], action: GitConfig["action"]): string {
  const issue = action === "comment";
  if (provider === "phabricator") {
    return issue ? "Enter the task or revision (T12 or D34)." : "Enter the revision (D34).";
  }
  return issue ? "Enter the issue number." : "Enter the pull request number.";
}

/** Checks the settings of one node, by kind. */
export function checkNodeSettings(node: WorkflowNode, workflow: Pick<Workflow, "nodes" | "edges">, at: Report): void {
  const { data } = node;
  switch (data.kind) {
    case "call": {
      if (!data.config.workflowId.trim()) at("error", "Choose the workflow to call.");
      break;
    }
    case "classify": {
      const c = data.config;
      if (!c.text.trim()) at("error", "Enter what to classify.");
      if (c.categories.length === 0) at("error", "Add at least one category.");
      const seen = new Set<string>();
      for (const name of c.categories) {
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
      break;
    }
    case "agent": {
      const c = data.config;
      if (!c.task.trim()) at("error", "Enter the task.");
      if (!Number.isInteger(c.maxTurns) || c.maxTurns < 1 || c.maxTurns > MAX_AGENT_TURNS) {
        at("error", `Allow between 1 and ${MAX_AGENT_TURNS} turns.`);
      }
      if (!Number.isInteger(c.maxTokens) || c.maxTokens < 1 || c.maxTokens > MAX_TOKENS_LIMIT) {
        at("error", `Max tokens must be a whole number from 1 to ${MAX_TOKENS_LIMIT.toLocaleString("en")}.`);
      }
      if (!c.httpTool && !c.pageTool && !c.gitTool && !c.webSearch && !c.webFetch && !c.mcpServers.length) {
        at("warning", "No tools are switched on, so a Claude node would do the same.");
      }
      if (c.gitTool && c.phabricatorUrl.trim()) {
        if (!/^https?:\/\//i.test(c.phabricatorUrl.trim())) {
          at("error", "The Phabricator server's address must start with http:// or https://.");
        }
        if (!c.phabricatorTokenSecret.trim()) at("error", "Phabricator needs a token secret (a Conduit API token).");
      }
      for (const secret of [c.gitTokenSecret, c.phabricatorTokenSecret]) {
        if (secret && !/^[A-Za-z0-9_]+$/.test(secret)) {
          at("error", "The token secret name may only contain letters, digits and _.");
        }
      }
      break;
    }
    case "claude": {
      const c = data.config;
      if (!c.prompt.trim()) at("error", "The prompt is empty.");
      if (!Number.isInteger(c.maxTokens) || c.maxTokens < 1 || c.maxTokens > MAX_TOKENS_LIMIT) {
        at("error", `Max tokens must be a whole number from 1 to ${MAX_TOKENS_LIMIT.toLocaleString("en")}.`);
      }
      if (c.outputFormat === "json") {
        if (!c.jsonSchema.trim()) {
          at("error", "JSON output needs a JSON schema.");
        } else {
          for (const problem of checkJsonSchema(c.jsonSchema).problems) at("error", problem);
        }
      }
      break;
    }
    case "http": {
      const c = data.config;
      const url = c.url.trim();
      if (!/^https?:\/\/\S+/i.test(url) && !url.startsWith("{{")) {
        at("error", "The URL must start with http:// or https://.");
      }
      // Headers with placeholders can only be checked once the run fills them in.
      if (c.headers.trim() && !c.headers.includes("{{")) {
        try {
          const parsed = JSON.parse(c.headers);
          if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) throw new Error();
        } catch {
          at("error", 'Headers must be a JSON object, for example {"Accept": "application/json"}.');
        }
      }
      break;
    }
    case "email": {
      const c = data.config;
      if (!c.to.trim()) at("error", "Enter at least one recipient.");
      if (!c.subject.trim()) at("error", "Enter a subject.");
      if (!c.body.trim()) at("error", "Enter the message.");
      if (!/^[A-Za-z0-9_]+$/.test(c.smtpSecret)) {
        at("error", "The SMTP secret name may only contain letters, digits and _.");
      }
      break;
    }
    case "teams": {
      const c = data.config;
      if (c.via === "webhook") {
        if (!c.text.trim()) at("error", "Enter the message.");
        if (!/^[A-Za-z0-9_]+$/.test(c.webhookSecret)) {
          at("error", "The webhook secret name may only contain letters, digits and _.");
        }
        break;
      }
      if (!c.account) at("error", "Choose the Microsoft account to use (connect one under Settings).");
      const fixed = (text: string) => text.trim() && !text.includes("{{");
      const message = c.action === "reply" && fixed(c.message) ? teamsMessage(c.message) : null;
      if (c.action === "reply") {
        if (!c.message.trim()) {
          at("error", "Enter the link of the message to reply to.");
        } else if (fixed(c.message) && !message) {
          at("error", "The message must be its link (its ⋯ menu › Copy link) or its id.");
        }
      }
      if (c.action === "channel" || c.action === "read-channel" || (c.action === "reply" && !message?.channel)) {
        if (!c.channel.trim()) {
          at("error", "Enter the channel's link (its ⋯ menu › Get link to channel).");
        } else if (fixed(c.channel) && !teamsChannel(c.channel)) {
          at("error", "The channel must be its link (its ⋯ menu › Get link to channel).");
        }
      }
      if (c.action === "chat" || c.action === "read-chat") {
        if (!c.chat.trim()) {
          at("error", "Enter the chat's link or id (list the account's chats to find it).");
        } else if (fixed(c.chat) && !teamsChat(c.chat)) {
          at("error", "The chat must be its link or its id (19:…).");
        }
      }
      if (c.action === "channel" || c.action === "reply" || c.action === "chat") {
        if (!c.text.trim()) at("error", "Enter the message.");
      }
      if (
        (c.action === "read-channel" || c.action === "read-chat") &&
        (!Number.isInteger(c.limit) || c.limit < 1 || c.limit > 50)
      ) {
        at("error", "Read between 1 and 50 messages.");
      }
      break;
    }
    case "discord": {
      const c = data.config;
      if (!c.text.trim()) at("error", "Enter the message.");
      if (!/^[A-Za-z0-9_]+$/.test(c.webhookSecret)) {
        at("error", "The webhook secret name may only contain letters, digits and _.");
      }
      break;
    }
    case "slack": {
      const c = data.config;
      if (!c.text.trim()) at("error", "Enter the message.");
      if (!/^[A-Za-z0-9_]+$/.test(c.webhookSecret)) {
        at("error", "The webhook secret name may only contain letters, digits and _.");
      }
      break;
    }
    case "git": {
      const c = data.config;
      const phab = c.provider === "phabricator";
      const filled = (v: string) => v.trim() !== "";
      const templated = (v: string) => v.includes("{{");
      if (phab) {
        if (!filled(c.baseUrl)) at("error", "Enter the Phabricator server's address.");
        if (c.action === "get-file") at("error", "Reading a file isn't available for Phabricator.");
        if (c.action === "comment-pr") {
          at("error", 'On Phabricator, use "Comment on a task or revision" with the revision (D34).');
        }
        if (c.action === "merge-pr") {
          at("error", "Phabricator revisions are landed from a working copy (arc land), not through its API.");
        }
        if (c.action === "create-pr") {
          if (!filled(c.diff)) at("error", "Enter the diff to make the revision from, such as {{input}}.");
          if (!filled(c.title)) at("error", "Enter the revision title.");
          if (!filled(c.testPlan)) at("warning", "Most Phabricator servers require a test plan.");
          if (filled(c.repo) && !templated(c.repo) && !c.repo.trim().startsWith("PHID-REPO-")) {
            at("error", "The repository must be a PHID (PHID-REPO-…), or empty.");
          }
        }
        if (c.action === "update-pr" && filled(c.targetBranch)) {
          at("error", "Phabricator revisions have no target branch to change.");
        }
        if (!filled(c.tokenSecret)) at("error", "Phabricator needs a token secret (a Conduit API token).");
        const n = c.number.trim();
        if (n && !templated(n)) {
          if (c.action === "comment" && !/^[TD]\d+$/i.test(n)) {
            at("error", "Enter the task or revision as T12 or D34.");
          } else if ((c.action === "get-pr" || c.action === "update-pr") && !/^D?\d+$/i.test(n)) {
            at("error", "Enter the revision as D34.");
          }
        }
      } else if (!filled(c.repo)) {
        at(
          "error",
          c.provider === "github" ? "Enter the repository as owner/name." : "Enter the project as group/name.",
        );
      }
      if (c.action === "get-file" && !phab && !filled(c.path)) at("error", "Enter the file path.");
      if (["get-pr", "comment", "comment-pr", "update-pr", "merge-pr"].includes(c.action) && !filled(c.number)) {
        at("error", missingNumberMessage(c.provider, c.action));
      }
      if (c.action === "create-issue" && !filled(c.title)) at("error", "Enter the issue title.");
      if ((c.action === "comment" || c.action === "comment-pr") && !filled(c.body)) at("error", "Enter the comment.");
      if (c.action === "merge-pr" && c.provider === "gitlab" && c.mergeMethod === "rebase") {
        at(
          "error",
          "GitLab can't rebase while merging; the project's merge method decides that. Pick merge or squash.",
        );
      }
      if (c.action === "create-pr" && !phab) {
        if (!filled(c.sourceBranch)) at("error", "Enter the branch with the changes.");
        if (!filled(c.title)) at("error", "Enter the pull request title.");
        if (filled(c.sourceBranch) && c.sourceBranch.trim() === c.targetBranch.trim() && !templated(c.sourceBranch)) {
          at("error", "The branch with the changes and the target branch must differ.");
        }
      }
      if (c.action === "update-pr" && !filled(c.title) && !filled(c.body) && !filled(c.targetBranch) && !c.state) {
        at("error", "Enter at least one change: a new title, description, target branch, or close or reopen.");
      }
      const writes = ["create-issue", "comment", "comment-pr", "create-pr", "update-pr", "merge-pr"];
      if (writes.includes(c.action) && !phab && !filled(c.tokenSecret)) {
        at("error", "Changing things on the server needs a token secret.");
      }
      if (c.tokenSecret && !/^[A-Za-z0-9_]+$/.test(c.tokenSecret)) {
        at("error", "The token secret name may only contain letters, digits and _.");
      }
      if (c.baseUrl.trim() && !/^https?:\/\//i.test(c.baseUrl.trim()) && !c.baseUrl.trim().startsWith("{{")) {
        at("error", "The API URL must start with http:// or https://.");
      }
      break;
    }
    case "mcp": {
      const c = data.config;
      if (!c.server.trim()) {
        at("error", "Pick an MCP server.");
      } else if (c.action === "tool" && !c.tool.trim()) {
        at("error", "Pick a tool.");
      } else if (c.action === "resource" && !c.uri.trim()) {
        at("error", "Pick a resource or enter its URI.");
      } else if (c.action === "prompt" && !c.prompt.trim()) {
        at("error", "Pick a prompt.");
      }
      if (c.action !== "resource") {
        try {
          const args: unknown = JSON.parse(c.arguments.trim() || "{}");
          if (typeof args !== "object" || args === null || Array.isArray(args)) {
            at("error", "The arguments must be a JSON object, such as {}.");
          }
        } catch {
          at("error", 'The arguments aren\'t valid JSON. Put placeholders inside quotes: "{{input}}".');
        }
      }
      if (!Number.isInteger(c.timeoutSeconds) || c.timeoutSeconds < 0 || c.timeoutSeconds > 3600) {
        at("error", "Set a time limit between 0 and 3600 seconds (0 for the default).");
      }
      break;
    }
    case "rss": {
      const c = data.config;
      const url = c.url.trim();
      if (!/^https?:\/\/\S+/i.test(url) && !url.startsWith("{{")) {
        at("error", "The feed URL must start with http:// or https://.");
      }
      if (!Number.isInteger(c.limit) || c.limit < 1 || c.limit > MAX_FEED_ITEMS) {
        at("error", `Keep between 1 and ${MAX_FEED_ITEMS} items.`);
      }
      break;
    }
    case "browser": {
      const c = data.config;
      const url = c.url.trim();
      if (!/^https?:\/\/\S+/i.test(url) && !url.startsWith("{{")) {
        at("error", "The URL must start with http:// or https://.");
      }
      if (c.action === "selector" && !c.selector.trim()) at("error", "Enter a CSS selector.");
      break;
    }
    case "merge": {
      if (workflow.edges.filter((e) => e.target === node.id).length === 1) {
        at("warning", "Only one input is connected; Merge is for combining several.");
      }
      break;
    }
    case "wait": {
      const { seconds } = data.config;
      if (!Number.isFinite(seconds) || seconds < 0 || seconds > MAX_WAIT_SECONDS) {
        at("error", `Wait between 0 and ${MAX_WAIT_SECONDS} seconds.`);
      }
      break;
    }
    case "code": {
      const c = data.config;
      if (!c.code.trim()) at("error", "Write some code.");
      if (!Number.isFinite(c.timeoutSeconds) || c.timeoutSeconds < 1 || c.timeoutSeconds > MAX_CODE_SECONDS) {
        at("error", `The time limit must be from 1 to ${MAX_CODE_SECONDS} seconds.`);
      }
      break;
    }
    case "extract": {
      const c = data.config;
      if (c.pattern === "custom") {
        if (!c.regex) {
          at("error", "Enter the regular expression.");
        } else {
          try {
            new RegExp(c.regex);
          } catch {
            at("error", "The regular expression is not valid.");
          }
        }
      }
      break;
    }
    case "limit": {
      const c = data.config;
      if (!Number.isInteger(c.take) || c.take < 1) at("error", "Keep at least 1 item.");
      if (!Number.isInteger(c.skip) || c.skip < 0) at("error", "Skip must be a whole number, 0 or more.");
      break;
    }
    case "database": {
      const c = data.config;
      if (!c.query.trim()) at("error", "Enter the SQL query.");
      if (/\{\{/.test(c.query)) {
        at(
          "error",
          "Don't put placeholders in the SQL; use $1, $2… (Postgres) or ? (SQLite) and list the values under Parameters.",
        );
      }
      if (!Number.isInteger(c.maxRows) || c.maxRows < 1 || c.maxRows > MAX_DB_ROWS) {
        at("error", `Return between 1 and ${MAX_DB_ROWS} rows.`);
      }
      if (c.engine === "sqlite" && !c.sqlitePath.trim()) at("error", "Enter the SQLite file, inside the files folder.");
      if (c.engine === "postgres" && !/^[A-Za-z0-9_]+$/.test(c.connectionSecret)) {
        at("error", "The connection secret name may only contain letters, digits and _.");
      }
      break;
    }
    case "aws": {
      const c = data.config;
      if (!/^[a-z]{2}(-[a-z]+)+-\d$/.test(c.region.trim())) at("error", "Enter the region, such as us-east-1.");
      for (const [label, name] of [
        ["access key", c.accessKeySecret],
        ["secret key", c.secretKeySecret],
      ] as const) {
        if (!/^[A-Za-z0-9_]+$/.test(name)) {
          at("error", `The ${label} secret name may only contain letters, digits and _.`);
        }
      }
      if (c.sessionTokenSecret && !/^[A-Za-z0-9_]+$/.test(c.sessionTokenSecret)) {
        at("error", "The session token secret name may only contain letters, digits and _.");
      }
      if (c.endpoint.trim() && !/^https?:\/\/[^\s/]+(\/\S*)?$/.test(c.endpoint.trim())) {
        at("error", "The endpoint must be an http:// or https:// address.");
      }
      if (c.action.startsWith("s3-")) {
        if (!/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(c.bucket.trim())) {
          at("error", "Enter the bucket's name: 3 to 63 lowercase letters, digits, dots and dashes.");
        }
        if (c.action !== "s3-list" && !c.key.trim()) at("error", "Enter the object's key, such as reports/today.csv.");
        if (c.key.startsWith("/")) {
          at("warning", "S3 keys don't usually start with /; this one makes a folder with no name.");
        }
      }
      if (c.action === "lambda-invoke" && !c.functionName.trim()) at("error", "Enter the function's name or ARN.");
      if (c.action === "sqs-send") {
        if (!/^https?:\/\/\S+\/\d+\/[\w.-]+$/.test(c.queueUrl.trim())) {
          at("error", "Enter the queue's URL, such as https://sqs.us-east-1.amazonaws.com/123456789012/orders.");
        }
        if (!c.content.trim()) at("error", "Enter the message.");
      }
      break;
    }
    case "gcp": {
      const c = data.config;
      if (!/^[A-Za-z0-9_]+$/.test(c.keySecret)) {
        at("error", "The key secret name may only contain letters, digits and _.");
      }
      if (c.endpoint.trim() && !/^https?:\/\/[^\s/]+(\/\S*)?$/.test(c.endpoint.trim())) {
        at("error", "The endpoint must be an http:// or https:// address.");
      }
      if (c.action.startsWith("gcs-")) {
        if (!/^[a-z0-9][a-z0-9._-]{1,220}[a-z0-9]$/.test(c.bucket.trim())) {
          at("error", "Enter the bucket's name: lowercase letters, digits, dots, dashes and _.");
        }
        if (c.action !== "gcs-list" && !c.object.trim()) {
          at("error", "Enter the object's name, such as reports/today.csv.");
        }
      }
      if (c.action === "run-call" && !/^(https:\/\/|\{\{)/.test(c.url.trim())) {
        at("error", "Enter the service's https:// URL, such as https://report-abc123-uc.a.run.app/.");
      }
      if (c.action === "pubsub-publish") {
        if (!/^(projects\/[a-z][a-z0-9-]{4,28}[a-z0-9]\/topics\/)?[A-Za-z][\w.~+%-]{2,254}$/.test(c.topic.trim())) {
          at("error", "Enter the topic's name, or projects/<project>/topics/<name>.");
        }
        if (!c.content.trim()) at("error", "Enter the message.");
      }
      break;
    }
    case "facebook": {
      const c = data.config;
      if (!c.account) {
        at("error", "Choose the Facebook account to use (connect one under Settings).");
      } else if (!c.page) {
        at("error", "Choose the Page.");
      }
      if (c.action === "post" && !c.message.trim() && !c.link.trim()) {
        at("error", "Enter the post's message or a link.");
      }
      if (c.action === "comments") {
        if (!c.postId.trim()) at("error", "Enter the post's id.");
        if (!Number.isInteger(c.limit) || c.limit < 1 || c.limit > 100) at("error", "Read between 1 and 100 comments.");
      }
      break;
    }
    case "instagram": {
      const c = data.config;
      if (!c.account) {
        at("error", "Choose the Facebook account the Instagram account is linked through.");
      } else if (!c.page) {
        at("error", "Choose the Instagram account.");
      }
      if (c.action !== "comments") {
        const url = c.mediaUrl.trim();
        if (!url) {
          at("error", `Enter the ${c.action === "reel" ? "video" : "photo"}'s public address.`);
        } else if (!url.includes("{{") && !/^https:\/\/\S+$/.test(url)) {
          at("error", "Instagram fetches the file itself, so give a public https:// address.");
        }
        if ([...c.caption].length > IG_CAPTION_LIMIT) {
          at("error", `Captions can be at most ${IG_CAPTION_LIMIT} characters.`);
        }
      } else {
        if (!c.mediaId.trim()) at("error", "Enter the post's media id.");
        if (!Number.isInteger(c.limit) || c.limit < 1 || c.limit > 50) at("error", "Read between 1 and 50 comments.");
      }
      break;
    }
    case "reddit": {
      const c = data.config;
      if (!c.account) at("error", "Choose the Reddit account to use (connect one under Settings).");
      const sub = c.subreddit.trim().replace(/^\/?r\//, "");
      if (c.action !== "comment" && !/^\w{2,21}$/.test(sub)) at("error", "Enter the subreddit's name, such as webdev.");
      if (c.action === "post") {
        if (!c.title.trim()) {
          at("error", "Enter the post's title.");
        } else if (!c.title.includes("{{") && [...c.title].length > REDDIT_TITLE_LIMIT) {
          at("error", `Titles can be at most ${REDDIT_TITLE_LIMIT} characters.`);
        }
        if (c.kind === "link" && !c.url.trim()) at("error", "Enter the link's address.");
      }
      if (c.action === "comment") {
        if (!c.thingId.trim()) at("error", "Enter the post (t3_…) or comment (t1_…) to reply to.");
        if (!c.text.trim()) at("error", "Enter the comment.");
      }
      if (c.action === "new" && (!Number.isInteger(c.limit) || c.limit < 1 || c.limit > 100)) {
        at("error", "Read between 1 and 100 posts.");
      }
      break;
    }
    case "linkedin": {
      const c = data.config;
      if (!c.account) at("error", "Choose the LinkedIn account to use (connect one under Settings).");
      if (!c.text.trim()) {
        at("error", "Enter the post's text.");
      } else if (!c.text.includes("{{") && [...c.text].length > LINKEDIN_POST_LIMIT) {
        at("error", `LinkedIn posts can be at most ${LINKEDIN_POST_LIMIT} characters.`);
      }
      if (c.author === "organization") {
        if (!/^(urn:li:organization:)?\d+$/.test(c.organizationId.trim())) {
          at("error", "Enter the company page's organization id (the number in its admin address).");
        }
        if (c.visibility === "CONNECTIONS") at("error", "Company page posts can only be public.");
      }
      break;
    }
    case "tiktok": {
      const c = data.config;
      if (!c.account) at("error", "Choose the TikTok account to use (connect one under Settings).");
      const url = c.videoUrl.trim();
      if (!url) {
        at("error", "Enter the video's public address.");
      } else if (!url.includes("{{") && !/^https:\/\/\S+$/.test(url)) {
        at("error", "TikTok fetches the video itself, so give a public https:// address.");
      }
      if (!c.title.includes("{{") && [...c.title].length > TIKTOK_CAPTION_LIMIT) {
        at("error", `Captions can be at most ${TIKTOK_CAPTION_LIMIT} characters.`);
      }
      if (c.privacy !== "SELF_ONLY") {
        at("warning", 'Until TikTok has reviewed the app, only "Only me" works; other choices are refused.');
      }
      break;
    }
    case "whatsapp": {
      const c = data.config;
      if (!/^[A-Za-z0-9_]+$/.test(c.tokenSecret)) {
        at("error", "The access token secret name may only contain letters, digits and _.");
      }
      if (!/^\d+$/.test(c.phoneNumberId.trim())) {
        at("error", "Enter the phone number id: a number from the app's WhatsApp › API setup page.");
      }
      const to = c.to.trim();
      if (!to) {
        at("error", "Enter the recipient's number.");
      } else if (!to.includes("{{") && !whatsappNumber(to)) {
        at("error", "Give the recipient's number with its country code, such as +44 7700 900123.");
      }
      if (c.mode === "template") {
        if (!c.template.trim()) at("error", "Enter the approved template's name.");
        if (!/^[a-z]{2,3}(_[A-Z]{2})?$/.test(c.language.trim())) {
          at("error", "Enter the template's language code, such as en_US.");
        }
      } else if (!c.text.trim()) {
        at("error", "Enter the message.");
      } else if (!c.text.includes("{{") && [...c.text].length > WHATSAPP_TEXT_LIMIT) {
        at("error", `WhatsApp messages can be at most ${WHATSAPP_TEXT_LIMIT} characters.`);
      }
      break;
    }
    case "messenger": {
      const c = data.config;
      if (!c.account) {
        at("error", "Choose the Facebook account to use (connect one under Settings).");
      } else if (!c.page) {
        at("error", "Choose the Page to send from.");
      }
      if (c.action === "send") {
        const recipient = c.recipient.trim();
        if (!recipient) {
          at("error", "Enter the person's id (list the Page's conversations to find it).");
        } else if (!recipient.includes("{{") && !/^\d+$/.test(recipient)) {
          at("error", "The person's id is a number: their id for this Page.");
        }
        if (!c.text.trim()) {
          at("error", "Enter the message.");
        } else if (!c.text.includes("{{") && [...c.text].length > MESSENGER_TEXT_LIMIT) {
          at("error", `Messenger messages can be at most ${MESSENGER_TEXT_LIMIT} characters.`);
        }
      } else if (!Number.isInteger(c.limit) || c.limit < 1 || c.limit > 100) {
        at("error", "List between 1 and 100 conversations.");
      }
      break;
    }
    case "viber": {
      const c = data.config;
      if (!/^[A-Za-z0-9_]+$/.test(c.tokenSecret)) {
        at("error", "The bot token secret name may only contain letters, digits and _.");
      }
      const receivers = viberReceivers(c.receivers);
      if (!receivers.length) {
        at("error", "Enter at least one receiver id.");
      } else if (!c.receivers.includes("{{") && receivers.length > VIBER_BROADCAST_LIMIT) {
        at("error", `Viber broadcasts reach at most ${VIBER_BROADCAST_LIMIT} people.`);
      }
      if (!c.text.trim()) {
        at("error", "Enter the message.");
      } else if (!c.text.includes("{{") && [...c.text].length > VIBER_TEXT_LIMIT) {
        at("error", `Viber messages can be at most ${VIBER_TEXT_LIMIT} characters.`);
      }
      const sender = c.senderName.trim();
      if (!sender || [...sender].length > VIBER_SENDER_LIMIT) {
        at("error", `Give the sender a name of 1 to ${VIBER_SENDER_LIMIT} characters.`);
      }
      break;
    }
    case "embeddings": {
      const c = data.config;
      if (!c.provider.trim()) {
        at(
          "error",
          "Choose a provider that makes embeddings: an OpenAI-compatible API or Gemini (Settings › Providers).",
        );
      }
      if (!c.query.trim()) at("error", "Enter the query to compare the items with.");
      if (!c.items.trim()) at("error", "Enter the items: a JSON list, or one per line.");
      if (!Number.isInteger(c.topK) || c.topK < 1 || c.topK > 100) at("error", "Output between 1 and 100 items.");
      break;
    }
    case "telegram": {
      const c = data.config;
      if (!/^[A-Za-z0-9_]+$/.test(c.tokenSecret)) {
        at("error", "The bot token secret name may only contain letters, digits and _.");
      }
      if (c.action === "send") {
        const chat = c.chatId.trim();
        if (!chat) {
          at("error", 'Enter the chat\'s id (run the node with "Read recent messages" to find it).');
        } else if (!chat.includes("{{") && !TELEGRAM_CHAT.test(chat)) {
          at("error", "The chat must be its id (a number) or a public channel's @name.");
        }
        if (!c.text.trim()) {
          at("error", "Enter the message.");
        } else if (c.parseMode === "none" && !c.text.includes("{{") && [...c.text].length > TELEGRAM_TEXT_LIMIT) {
          at("error", `Telegram messages can be at most ${TELEGRAM_TEXT_LIMIT} characters.`);
        }
        const reply = c.replyTo.trim();
        if (reply && !reply.includes("{{") && !/^\d+$/.test(reply)) {
          at("error", "The message to reply to must be its id.");
        }
      } else if (!Number.isInteger(c.limit) || c.limit < 1 || c.limit > 100) {
        at("error", "Read between 1 and 100 messages.");
      }
      break;
    }
    case "x": {
      const c = data.config;
      if (!c.account) at("error", "Choose the X account to use (connect one under Settings).");
      if (c.action !== "mentions") {
        if (!c.text.trim()) {
          at("error", "Enter the post's text.");
        } else if (!c.text.includes("{{") && [...c.text].length > X_POST_LIMIT) {
          at("warning", `Posts over ${X_POST_LIMIT} characters need X Premium.`);
        }
      }
      if (c.action === "reply" && !c.replyTo.trim()) at("error", "Enter the post to reply to (its id or address).");
      if (c.action === "mentions" && (!Number.isInteger(c.maxResults) || c.maxResults < 5 || c.maxResults > 100)) {
        at("error", "Read between 5 and 100 mentions.");
      }
      break;
    }
    case "azure": {
      const c = data.config;
      const secretName = (label: string, name: string) => {
        if (!/^[A-Za-z0-9_]+$/.test(name)) {
          at("error", `The ${label} secret name may only contain letters, digits and _.`);
        }
      };
      if (c.action.startsWith("blob-")) {
        secretName("storage", c.storageSecret);
        if (!/^(\$root|[a-z0-9](?!.*--)[a-z0-9-]{1,61}[a-z0-9])$/.test(c.container.trim())) {
          at("error", "Enter the container's name: 3 to 63 lowercase letters, digits and dashes.");
        }
        if (c.action !== "blob-list" && !c.blob.trim()) {
          at("error", "Enter the blob's name, such as reports/today.csv.");
        }
      }
      if (c.action === "function-call") {
        // http:// only on this machine, for trying a function locally.
        if (!/^(https:\/\/|http:\/\/(127\.0\.0\.1|localhost)[:/]|\{\{)/.test(c.url.trim())) {
          at("error", "Enter the function's https:// URL, such as https://my-app.azurewebsites.net/api/report.");
        }
        if (c.functionKeySecret) secretName("function key", c.functionKeySecret);
      }
      if (c.action === "servicebus-send") {
        secretName("Service Bus", c.serviceBusSecret);
        if (!/^[A-Za-z0-9][\w./-]{0,259}$/.test(c.queue.trim())) at("error", "Enter the queue's name.");
        if (!c.content.trim()) at("error", "Enter the message.");
      }
      break;
    }
    case "file": {
      const c = data.config;
      const p = c.path.trim();
      if (c.action !== "list" && !p) at("error", "Enter the file path, such as reports/today.txt.");
      if (p.startsWith("/") || /^[a-z]:/i.test(p)) {
        at("error", "Use a path inside the files folder, not an absolute path.");
      }
      if (p.replace(/\\/g, "/").split("/").includes("..")) at("error", 'Paths may not contain "..".');
      break;
    }
    case "datetime": {
      const c = data.config;
      if (!Number.isInteger(c.shiftAmount)) at("error", "Shift by a whole number.");
      if (c.timeZone.trim()) {
        try {
          new Intl.DateTimeFormat("en", { timeZone: c.timeZone.trim() });
        } catch {
          at("error", `"${c.timeZone}" isn't a time zone. Use a name such as Europe/Oslo or America/New_York.`);
        }
      }
      try {
        new Intl.DateTimeFormat(c.locale.trim() || "en-US");
      } catch {
        at("error", `"${c.locale}" isn't a language code. Use one such as en-US or de-DE.`);
      }
      break;
    }
    case "csv": {
      if (!data.config.delimiter) at("error", "Enter the separator, for example a comma.");
      break;
    }
    case "split": {
      const c = data.config;
      if (c.mode === "separator" && !c.separator) at("error", "Enter the separator to split on.");
      break;
    }
    case "approval": {
      const c = data.config;
      if (!c.message.trim()) at("error", "Enter what to ask.");
      if (!Number.isFinite(c.timeoutMinutes) || c.timeoutMinutes < 1 || c.timeoutMinutes > MAX_APPROVAL_MINUTES) {
        at("error", `Wait between 1 and ${MAX_APPROVAL_MINUTES} minutes.`);
      }
      break;
    }
    case "switch": {
      const c = data.config;
      if (c.cases.length === 0) at("error", "Add at least one case.");
      const seen = new Set<string>();
      for (const value of c.cases) {
        const key = c.caseSensitive ? value.trim() : value.trim().toLowerCase();
        if (seen.has(key)) at("error", `The case "${value}" is listed twice.`);
        seen.add(key);
      }
      break;
    }
    case "filter":
    case "condition": {
      const c = data.config;
      if (c.mode === "regex") {
        try {
          new RegExp(c.value);
        } catch {
          at("error", "The regular expression is not valid.");
        }
      }
      if (c.mode === "field" && !c.field.trim()) at("error", "Enter the JSON field to compare, for example urgency.");
      if (!c.value) at("warning", "The value to compare against is empty.");
      if (!workflow.edges.some((e) => e.source === node.id)) {
        at(
          "warning",
          data.kind === "condition" ? "Neither branch is connected." : "The output isn't connected to anything.",
        );
      }
      break;
    }
  }
}
