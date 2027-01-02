// What a workflow can contain, in one place, for any LLM: the generator's prompt, the MCP tool, the
// GET /api/workflow-format route and the editor's "Copy instructions for an LLM" all use workflowFormat(),
// so they can't drift apart. The settings and their defaults come from the node catalog; the allowed
// values from the import checks.
import {
  NODE_DEFAULTS,
  NODE_META,
  PALETTE,
} from "#lib/common/constants";
import { choicesOf } from "#lib/common/nodes/specs";
import { supportTriage } from "#lib/server/presets/support-triage.ts";
import { webDigest } from "#lib/server/presets/web-digest.ts";
import type {
  NodeKind,
  Preset,
  Workflow,
} from "#lib/common/types";

/**
 * What each node kind does, beyond its title, and the settings that need explaining. Typed over every
 * kind, so a new kind without a guide doesn't compile.
 */
export const NODE_GUIDE: Record<NodeKind, string> = {
  trigger:
    "Every workflow starts with exactly one. Its output is the run input (from the Run button, a webhook, a schedule, a Telegram message or an MCP call), or sampleInput when there's none.",
  claude:
    "Asks a model. prompt and system take placeholders. outputFormat json with jsonSchema (a JSON Schema, as text) makes the output JSON that If, Switch, JSON and Template nodes can read by field. forEach runs it once per item of a JSON list input, with {{item}}. Leave model empty for the default.",
  agent:
    "A model works on task over several turns (maxTurns) with tools: httpTool (HTTP requests), pageTool (read web pages in a browser), gitTool (read-only GitHub/GitLab/Phabricator), mcpServers (names of MCP servers set up in the app), webSearch/webFetch. With workspace (the output of a repository node that prepared one) it can read that repository's files, change them (editFiles), run its tests (runTests), and its changes are committed when commitMessage is set. allowedHosts, excludedPaths (one per line), allowedMethods, maxRequests and requestsPerSecond limit its HTTP and page tools; accounts names secrets it can sign in with. Outputs its final answer.",
  classify:
    "A model picks one of categories for text (placeholders work). Branches: one output per category, handle category:<name>, plus other. Passes its input on unchanged.",
  embeddings:
    "Ranks items (a JSON list or one per line) by similarity to query; outputs the topK closest as a JSON list of {score, item}. provider must be an OpenAI-compatible or Gemini provider set up in the app.",
  http: "Calls url with method; headers is JSON text; body takes placeholders. Outputs the response body (extractText turns HTML into readable text).",
  email: "Sends an email through the SMTP server in the secret smtpSecret. Passes its input on.",
  teams:
    'Posts text to a Teams channel through the webhook URL in webhookSecret (via "webhook"), or as a connected Microsoft account (via "account"). Passes its input on.',
  discord: "Posts text to Discord through the webhook URL in webhookSecret. Passes its input on.",
  slack: "Posts text to Slack through the incoming webhook URL in webhookSecret. Passes its input on.",
  telegram:
    "Sends text to chatId (a number or a public channel's @name) as the bot whose token is in tokenSecret; or reads recent messages (action updates). file, here and in the other messaging and social nodes, is a photo or other file to send: a path in the app's files folder or an https:// address; empty for none.",
  whatsapp:
    "Sends a WhatsApp message to a phone number with its country code: text (only within 24 hours of the person's last message) or an approved template with params, one per line. file as in telegram.",
  messenger:
    "Messages someone who wrote to a Facebook Page (recipient is their id for the Page), as a connected account.",
  viber: "Sends text to Viber subscribers (receivers, one id per line) as the bot in tokenSecret.",
  git: "GitHub, GitLab or Phabricator: action get-file, list-issues, get-issue (with text, comments and the pullRequests that mention it), get-pr, create-issue, comment, comment-pr, create-pr, update-pr, merge-pr, list-merged (after the day in since), get-run (a CI run with its failed jobs' logs), create-release (tag in ref) on repo (owner/name). Token in tokenSecret. With provider auto, repo is the full address of a repository, issue, pull request or run, and number and tokenSecret stay empty. forEach adds the result to each item (issue, pullRequest, comment), one at a time.",
  repository:
    "Works on a repository on the app's machine, one set up under Settings (repository: its name or owner/name). action list outputs the repositories that are set up; prepare makes a worktree with a new branch (from base, or the default branch; without branch, a copy to read) and outputs JSON that the others take as workspace ({{input}} or {{node.<id>}}); test runs its tests ({passed, commands}); diff outputs the changes as text; commit (message); push (needs an Approval before it); remove. An Agent with the same workspace makes the changes. forEach adds the result to each item, one at a time.",
  rss: "Reads the newest items of the feed at url as a JSON list of {title, link, published, summary}.",
  mcp: "Calls a tool (arguments as JSON text), reads a resource or gets a prompt from an MCP server set up in the app (server is its name).",
  browser: "Opens url in a headless browser and outputs its text, HTML, the elements matching selector, or its links.",
  code: "Runs JavaScript in a sandbox: `input` is the input as text, `data` the same parsed as JSON (or null); what the code returns is the output.",
  template: "Outputs template with placeholders filled, such as a message built from several nodes' outputs.",
  call: "Runs another saved workflow (workflowId) with input, and outputs its results. In forEach mode, set input to {{item}}.",
  approval:
    "Pauses the run until a person approves or rejects in the app. Branches: handles approved and rejected. message says what to check. Put one before anything that posts, sends, merges or writes, unless told otherwise.",
  switch:
    "Branches on the input (or a JSON field) matching one of cases. Branches: handle case:<value> for each case, plus default.",
  condition:
    "Branches true or false on the input: contains, equals or matches (regex) value, or a JSON field (mode field, field and value). Branches: handles true and false.",
  split: "Turns text into a JSON list: by lines, by separator, or a JSON array.",
  extract: "Pulls emails, urls, numbers or a custom regex out of text, as a JSON list.",
  json: "Picks the field at path (dots for nested fields) from JSON input.",
  wait: "Waits seconds, then passes its input on.",
  database:
    "Runs one read-only SQL query on Postgres (connection URL in connectionSecret) or SQLite (sqlitePath); params is a JSON list for $1, $2…. Outputs the rows as JSON.",
  file: "Reads, writes, appends to or lists files at path inside the app's files folder. encoding base64 is for images and other binary files, also in aws, gcp and azure.",
  aws: "S3 (get, put, list), Lambda (invoke) or SQS (send), with the keys in the secrets named.",
  gcp: "Cloud Storage (get, put, list), Cloud Run (call url) or Pub/Sub (publish), with the service account key in keySecret.",
  azure: "Blob Storage (get, put, list), an Azure Function (call url) or Service Bus (send), with the secrets named.",
  facebook:
    "Posts to a Facebook Page (message, with link or file), reads a post's comments, or replies to one (action reply, commentId, message), as a connected account.",
  instagram:
    "Publishes a photo (public https:// address in mediaUrl) or reel (address, or path in the files folder), reads a post's comments, or replies to one (action reply, commentId, the reply in caption), as a connected account.",
  reddit:
    "Submits a post (kind self, link, or image with file), comments on thingId, or reads a subreddit's newest posts (new) or a post's comments (comments, thingId), as a connected account.",
  linkedin:
    "Posts text, and an image in file if given, or comments on a post or comment (action comment, replyTo), as the connected member or a company page.",
  tiktok: "Posts a video (videoUrl: a path in the files folder or a public address), as a connected account.",
  x: "Posts or replies to a post, with an image or video in file if given, or reads mentions, as a connected account.",
  datetime: "Outputs the current time or a date from the input, shifted and formatted.",
  csv: "Turns CSV text into a JSON list of objects (parse), or a JSON list into CSV (format).",
  aggregate: "Counts, sums, averages, or finds min, max or distinct values of a JSON list, optionally by groupBy.",
  limit: "Keeps take items of a JSON list, from the start or end, after skipping skip.",
  sort: "Sorts a JSON list by field.",
  filter: "Keeps the items of a JSON list that match (or don't).",
  merge: "Waits for all its inputs and combines them into a JSON object, a list, or joined text.",
  output: "Collects a final result under label. A workflow can have several; a run returns each one's result.",
};

/** Node kinds that post, send, merge or write: the generator adds an Approval before them. */
export const ACTING_KINDS: NodeKind[] = [
  "email",
  "teams",
  "discord",
  "slack",
  "telegram",
  "whatsapp",
  "messenger",
  "viber",
  "git",
  "repository",
  "file",
  "aws",
  "gcp",
  "azure",
  "facebook",
  "instagram",
  "reddit",
  "linkedin",
  "tiktok",
  "x",
];

/** A preset as a workflow in the import format, for the examples. */
const example = (preset: Preset): Workflow => ({
  id: "",
  name: preset.name,
  description: preset.description,
  nodes: preset.nodes.map((node) => ({ ...node, position: { x: 0, y: 0 } })),
  edges: preset.edges,
});

/** Kinds the short instructions always describe in full: the ones most workflows use. */
const CORE_KINDS: NodeKind[] = [
  "trigger",
  "output",
  "claude",
  "template",
  "condition",
  "approval",
  "json",
  "split",
  "merge",
];

/** Words in a description that suggest a kind, besides its own name and title. */
const KIND_WORDS: Partial<Record<NodeKind, string[]>> = {
  rss: ["feed", "atom", "news"],
  git: ["github", "gitlab", "phabricator", "phorge", "pull request", "merge request", "issue", "repo", "commit"],
  repository: ["clone", "branch", "worktree", "fix", "implement", "codebase", "tests"],
  aws: ["s3", "lambda", "sqs", "amazon"],
  gcp: ["google cloud", "gcs", "cloud storage", "pub/sub", "pubsub", "cloud run", "cloud function"],
  azure: ["blob", "azure function", "service bus"],
  email: ["mail", "smtp", "inbox"],
  database: ["sql", "postgres", "sqlite", "database", "query", "table", "rows"],
  browser: ["web page", "webpage", "website", "scrape", "page", "site"],
  http: ["api", "url", "endpoint", "request", "fetch", "download", "webhook"],
  classify: ["categor", "triage", "label", "sort into", "classif"],
  agent: ["research", "tools", "investigate", "browse"],
  embeddings: ["similar", "embedding", "relevant", "semantic", "closest", "match"],
  datetime: ["date", "today", "yesterday", "week", "timestamp", "time zone"],
  csv: ["spreadsheet", "comma"],
  filter: ["filter", "only the", "keep the", "drop the", "remove the"],
  sort: ["sort", "order by", "rank"],
  limit: ["first", "top", "newest", "latest", "at most"],
  aggregate: ["count", "sum", "average", "total", "how many"],
  extract: ["extract", "emails", "links", "phone"],
  file: ["file", "save to", "folder", "disk"],
  code: ["javascript", "script", "calculate", "compute"],
  call: ["another workflow", "sub-workflow", "call workflow"],
  wait: ["wait", "delay", "pause"],
  switch: ["depending on", "one of", "case"],
  x: ["tweet", "x.com", "twitter"],
  teams: ["microsoft teams"],
  whatsapp: ["whats app"],
};

/**
 * The kinds a description probably needs: the core ones, any it names (by kind, title or a usual word),
 * and those already in the workflow being changed.
 */
export function likelyKinds(
  description: string,
  current: NodeKind[] = [],
): NodeKind[] {
  const text = ` ${description.toLowerCase()} `;
  const named = (Object.keys(NODE_GUIDE) as NodeKind[]).filter((kind) => {
    const words = [kind, NODE_META[kind].title.toLowerCase(), ...(KIND_WORDS[kind] ?? [])];
    return words.some((word) => (word.length <= 3 ? new RegExp(`\\b${word}\\b`).test(text) : text.includes(word)));
  });

  return [...new Set([...CORE_KINDS, ...named, ...current])];
}

/** The examples: both presets, or in the short form only the shorter one. */
function examples(short: boolean): Preset[] {
  const both = [supportTriage, webDigest];
  if (!short) {
    return both;
  }

  return [
    both.reduce((first, second) =>
      JSON.stringify(example(first)).length <= JSON.stringify(example(second)).length ? first : second,
    ),
  ];
}

/** One kind's entry: what it is, its settings with their defaults, and the values some settings allow. */
function kindEntry(kind: NodeKind): string {
  const meta = NODE_META[kind];
  const allowed = Object.entries(choicesOf(kind))
    .map(([key, values]) => `${key}: ${values.map((value) => JSON.stringify(value)).join(" | ")}`)
    .join("; ");

  return [
    `### ${kind} (${meta.title})`,
    NODE_GUIDE[kind],
    `Settings, with defaults: ${JSON.stringify(NODE_DEFAULTS[kind].config)}`,
    ...(allowed ? [`Allowed values: ${allowed}`] : []),
  ].join("\n");
}

/**
 * Instructions any LLM can follow to write a workflow this app imports: the JSON shape, the rules, each
 * node kind and two examples. `secrets` names the secrets that exist (never their values).
 */
export function workflowFormat(
  secrets: string[] = [],
  options: { only?: NodeKind[] } = {},
): string {
  const all = PALETTE.flatMap((group) => group.kinds);
  // The short form, for models with a small context: full entries for some kinds, a line for the rest.
  const kinds = options.only ? all.filter((kind) => options.only!.includes(kind)) : all;
  const others = all.filter((kind) => !kinds.includes(kind));

  return `# Tributary workflow format

A workflow is a JSON object. Nodes do the work; edges connect one node's output to the next node's input.
A node runs when all the nodes connected to it have run, with their outputs as its input (several inputs
are joined; a Merge node combines them deliberately).

## Shape

{
  "name": "Short name",
  "description": "One or two sentences: what it does.",
  "nodes": [
    { "id": "trigger", "data": { "kind": "trigger", "label": "Start", "config": { "sampleInput": "..." } } },
    { "id": "summarize", "data": { "kind": "claude", "label": "Summarize", "config": { "prompt": "Summarize:\\n\\n{{input}}" } } }
  ],
  "edges": [ { "id": "e1", "source": "trigger", "target": "summarize", "sourceHandle": null } ]
}

## Rules

- Node ids: letters, digits, _ and -; unique; short and descriptive, such as "fetch-feed". Edge ids unique.
- Exactly one trigger node, first. End each path with an output node, whose result the run returns.
- data.config holds only the settings you change; every other setting keeps its default. Use only the
  settings listed for the kind, with the type of their default; a setting with allowed values takes one of them.
- Branching nodes (condition, switch, classify, approval) have one output per branch: set the edge's
  sourceHandle to the branch's handle, as each kind says. Other nodes have one output: sourceHandle null.
- "errorBranch": true in a node's data adds an output with handle "error" that gets the error message
  when the node fails, instead of stopping the run.
- "goOnAfterFailure": true in a node's data goes on with the error message as the node's output when it
  fails, for one of several sources or checks that the rest can do without. The next node must expect
  such a text. Not with errorBranch, and not for branching nodes.
- Placeholders in text settings: {{input}} is the node's input (all its connected nodes' outputs,
  joined); {{inputs.<name>}} is one connected node's output, by that node's label (or id), for a node
  with several inputs; {{node.<id>}} is any earlier node's whole output; {{item}}, {{item.<field>}} and
  {{index}} in "once per item" (forEach) mode; {{message.chat}}, {{message.id}} and {{message.from}} are the chat, message
  and sender when a Telegram message started the run (empty otherwise). To use one field of JSON, pick it with
  a json node first, or test it with condition or switch in field mode.
- Secrets: never write a key, password, token or webhook URL. Settings ending in "Secret" take a secret's
  NAME (such as "SLACK_WEBHOOK_URL"; the person enters its value in the app); other text
  can use {{secret.NAME}}.${secrets.length ? ` Secrets that exist: ${secrets.join(", ")}.` : " No secrets exist yet; choose clear names, and say which ones the person must add."}
- Put an approval node before anything that posts, sends, merges or writes (email, chat messages,
  social posts, Git changes, file and cloud writes), unless the description says not to.
- Leave model settings empty, so the app's default model is used, unless the description names a model.
- Keep it as small as does the job. Don't invent addresses, recipients, repositories or channel ids:
  leave them empty or use an obvious placeholder, and list them for review.

## Node kinds

${kinds.map(kindEntry).join("\n\n")}
${
  others.length
    ? `\n### Other kinds\n\nThese exist too. Use one only when nothing above does the job; give it an empty config (its settings keep their defaults) and list it in review for the person to set up.\n\n${others.map((kind) => `- ${kind} (${NODE_META[kind].title}): ${NODE_META[kind].description}`).join("\n")}\n`
    : ""
}
## Examples

${examples(Boolean(options.only))
  .map((preset) => `### ${preset.name}\n\n${JSON.stringify(example(preset))}`)
  .join("\n\n")}
`;
}

/** How the generator's model must reply, after the format. */
export const REPLY_FORMAT = `## Your reply

Reply with one JSON object and nothing else, in one of two forms.

When the description leaves out something you can't sensibly choose (which channel, repository, or
recipient; what to do with the result), ask instead of guessing:

{ "questions": ["Which Slack channel's webhook should it post to?", "..."] }

Otherwise, the workflow:

{
  "workflow": { "name": "...", "description": "...", "nodes": [...], "edges": [...] },
  "summary": "One or two sentences on what it does.",
  "review": [ { "node": "<node id>", "note": "What the person must check or fill in, such as the recipients." } ]
}

List in review every setting you left empty or guessed, and every node that posts, sends, merges or writes.`;
