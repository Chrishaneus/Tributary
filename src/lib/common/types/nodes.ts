// Node kinds and the settings of each.
import type { FILE_ENCODINGS } from "#lib/common/constants";

export type Effort = "low" | "medium" | "high" | "xhigh" | "max";

export interface TriggerConfig {
  /** Default input used when a run is started without one. */
  sampleInput: string;
}

export interface ClaudeConfig {
  /** The provider's id (Settings › Providers); empty for the app's default provider. */
  provider: string;
  /** Empty for the workflow's default model. */
  model: string;
  /** Tried when the model is overloaded or no longer offered, after the node's retries; empty for none. */
  fallbackModel: string;
  system: string;
  /** Prompt template. `{{input}}` is the joined output of upstream nodes; `{{node.<id>}}` is a specific node's output. */
  prompt: string;
  effort: Effort;
  maxTokens: number;
  /** "json" makes Claude answer with JSON that matches `jsonSchema` (structured outputs). */
  outputFormat: "text" | "json";
  /** JSON Schema text, used when outputFormat is "json". */
  jsonSchema: string;
  /** Stream a summary of Claude's reasoning to the canvas. */
  showThinking: boolean;
  /** Let Claude search the web (Anthropic-hosted tool). */
  webSearch: boolean;
  /** Let Claude fetch web pages whose URLs appear in the prompt or search results (Anthropic-hosted tool). */
  webFetch: boolean;
  /** Extra attempts after a failure (0 = none). */
  retries: number;
  /** Seconds before an attempt is stopped (0 = no limit). */
  timeoutSeconds: number;
  /** Run once per item of a JSON list input, with {{item}} and {{index}}. */
  forEach: boolean;
}

export interface HttpConfig {
  method: "GET" | "POST" | "PUT" | "DELETE";
  url: string;
  headers: string; // JSON object as text
  body: string;
  /** Extra attempts after a failure (0 = none). */
  retries: number;
  /** Seconds before an attempt is stopped (0 = the 30-second default). */
  timeoutSeconds: number;
  /** Turn an HTML response into readable text (title, paragraphs, links). */
  extractText: boolean;
  /** Run once per item of a JSON list input, with {{item}} and {{index}}. */
  forEach: boolean;
}

export interface TemplateConfig {
  template: string;
  /** Run once per item of a JSON list input, with {{item}} and {{index}}. */
  forEach: boolean;
}

export interface ConditionConfig {
  /** "field" parses the input as JSON and compares one field (`field`, dot-separated path) to `value`. */
  mode: "contains" | "equals" | "regex" | "field";
  value: string;
  field: string;
  caseSensitive: boolean;
}

export type GitProviderName = "github" | "gitlab" | "phabricator";

export interface GitConfig {
  /** "auto" finds the provider, server, token and number from the address in `repo`. */
  provider: GitProviderName | "auto";
  /** API base URL for self-hosted servers; empty for github.com / gitlab.com. Phabricator needs its server's URL. */
  baseUrl: string;
  action:
    | "get-file"
    | "list-issues"
    | "get-issue"
    | "get-pr"
    | "create-issue"
    | "comment"
    | "comment-pr"
    | "create-pr"
    | "update-pr"
    | "merge-pr"
    | "list-merged"
    | "get-run"
    | "create-release";
  /**
   * owner/name on GitHub, group/name on GitLab. On Phabricator, optionally the repository of new revisions: its PHID,
   * short name or callsign. With the "auto" provider, the address of what the action is about.
   */
  repo: string;
  path: string;
  /** get-file: a branch, tag or commit, or empty for the default branch. create-release: the release's tag. */
  ref: string;
  /** Issue, pull/merge request or CI run number. On Phabricator, a task (T12) or revision (D34). */
  number: string;
  title: string;
  body: string;
  /** create-pr: the branch with the changes. */
  sourceBranch: string;
  /** create-pr: the branch to merge into (empty for the default branch). update-pr: a new one, or empty. */
  targetBranch: string;
  /** create-pr on Phabricator: the raw diff to make the revision from (usually {{input}}). */
  diff: string;
  /** create-pr on Phabricator: the test plan, which servers require unless they turn it off. */
  testPlan: string;
  /** list-merged: the day after which they were merged, as 2027-01-31. */
  since: string;
  /** create-pr and create-release: make it a draft. GitLab has no draft releases. */
  draft: boolean;
  /** update-pr: close or reopen it, or leave the state alone. */
  state: "" | "close" | "reopen";
  /** merge-pr: a merge commit, one squashed commit, or (GitHub only) the commits rebased onto the target. */
  mergeMethod: "merge" | "squash" | "rebase";
  /** Secret holding the token: "GITHUB_TOKEN" reads SECRET_GITHUB_TOKEN. Empty for no token. */
  tokenSecret: string;
  /** Run once per item of a JSON list input, one at a time. */
  forEach: boolean;
}

/** Works on a repository on this machine: in a worktree of its own, with the commands from the settings. */
export interface RepositoryConfig {
  action: "list" | "prepare" | "test" | "diff" | "commit" | "push" | "remove";
  /** prepare: its name under Settings › Repositories, its address, or owner/name. */
  repository: string;
  /** prepare: the new branch for the change; empty for a copy to read, without a branch. */
  branch: string;
  /** prepare: the branch to start from, which may be another worktree's; empty for the default branch. */
  base: string;
  /** All others: the worktree, as the output of the node that prepared it. */
  workspace: string;
  /** commit: the message. */
  message: string;
  /** push: leave out repositories on Phabricator, where a diff is sent for review instead of a branch. */
  skipPhabricator: boolean;
  /** Run once per item of a JSON list input, one at a time. */
  forEach: boolean;
}

export interface BrowserConfig {
  url: string;
  /** text: rendered page text; html: the page's HTML; selector: text of matching elements; links: the page's links. */
  action: "text" | "html" | "selector" | "links";
  /** CSS selector for the "selector" action. */
  selector: string;
  /** Optional CSS selector to wait for before reading the page. */
  waitFor: string;
  /** Extra attempts after a failure (0 = none). */
  retries: number;
  /** Seconds before an attempt is stopped (0 = no limit beyond the 30-second page load). */
  timeoutSeconds: number;
}

/** Keeps the items of a JSON list that pass the same tests as an If node. */
export interface FilterConfig extends ConditionConfig {
  /** Keep the items that match, or the ones that don't. */
  keep: "matching" | "non-matching";
}

export interface MergeConfig {
  /**
   * object: a JSON object keyed by each input node's name; list: a JSON list of the inputs;
   * text: the inputs joined with `separator`.
   */
  mode: "object" | "list" | "text";
  separator: string;
}

export interface WaitConfig {
  /** How long to wait before passing the input on. */
  seconds: number;
}

export interface SplitConfig {
  /** lines: one item per line; separator: split on `separator`; json: the input is already a JSON array. */
  mode: "lines" | "separator" | "json";
  separator: string;
}

export interface JsonConfig {
  /** Dot-separated path to pick, for example "items.0.title". Empty keeps the whole value. */
  path: string;
  /** Format objects and lists with indentation. */
  pretty: boolean;
}

export interface OutputConfig {
  label: string;
}

/** A message posted to a chat service's incoming webhook (Slack, Discord, Teams). */
export interface ChatWebhookConfig {
  /** The message; placeholders work. */
  text: string;
  /** Secret holding the webhook URL: "SLACK_WEBHOOK_URL" reads SECRET_SLACK_WEBHOOK_URL. */
  webhookSecret: string;
}

/** Posts a message to Slack through an incoming webhook. Slack formatting (mrkdwn) works. */
export type SlackConfig = ChatWebhookConfig;

/** Posts a message to a Discord channel through a webhook. Discord markdown works; at most 2000 characters. */
export interface DiscordConfig extends ChatWebhookConfig {
  /** A file to send along: a path in the files folder, or an https:// address; placeholders work. */
  file: string;
}

/**
 * Posts a message to a Teams channel through a Workflows webhook, as an Adaptive Card (markdown works);
 * or, as a connected Microsoft account, posts to a channel, replies in a thread, sends to a chat, or reads
 * messages.
 */
export interface TeamsConfig extends ChatWebhookConfig {
  via: "webhook" | "account";
  /** account: the connected account, as "microsoft:<id>". */
  account: string;
  /** account: what to do; list outputs the teams, channels and chats the account can use. */
  action: "channel" | "reply" | "chat" | "read-channel" | "read-chat" | "list";
  /** The channel's link, or "<team id>/<channel id>"; placeholders work. */
  channel: string;
  /** The chat's link or id; placeholders work. */
  chat: string;
  /** reply: the link or id of the channel message to reply to; placeholders work. */
  message: string;
  /** account: an image to show under the text: a path in the files folder, or an https:// address. */
  file: string;
  /** account: whether the text is plain or HTML. */
  format: "text" | "html";
  /** Reading: how many messages (1 to 50). */
  limit: number;
}

/** Reads an RSS or Atom feed into a JSON list of items. */
/** Calls one tool on one of the MCP servers in the MCP servers file. */
export interface McpConfig {
  /** The server's name in the MCP servers file. */
  server: string;
  /** Call a tool, read a resource, or get a prompt's messages. */
  action: "tool" | "resource" | "prompt";
  tool: string;
  /** The resource to read; may use placeholders. */
  uri: string;
  /** The prompt's name. */
  prompt: string;
  /**
   * The tool's or the prompt's arguments as a JSON object. Text values may use placeholders such as
   * {{input}}.
   */
  arguments: string;
  /** Longest a call may take; 0 for the default of two minutes. */
  timeoutSeconds: number;
}

export interface RssConfig {
  url: string;
  /** How many of the newest items to keep. */
  limit: number;
}

/** Sends its input down the branch of the first matching case, or the default branch. */
export interface SwitchConfig {
  /** equals: the whole value must match a case; contains: the value must contain it. */
  mode: "equals" | "contains";
  /** JSON field to compare (dot-separated); empty compares the whole input. */
  field: string;
  /** One branch per case, in order; the first match wins. */
  cases: string[];
  caseSensitive: boolean;
}

/** Pauses the run until a person approves or rejects in the editor. */
export interface ApprovalConfig {
  /** What the person is asked; placeholders work. */
  message: string;
  /** Minutes to wait before the run stops with an error. */
  timeoutMinutes: number;
}

/** Runs a JavaScript snippet in a sandbox; what it returns is the output. */
export interface CodeConfig {
  code: string;
  /** Seconds before the code is stopped. */
  timeoutSeconds: number;
}

/** Sends an email over SMTP. */
export interface EmailConfig {
  /** Recipients, separated by commas. */
  to: string;
  subject: string;
  body: string;
  /** A file to send along: a path in the files folder, or an https:// address; placeholders work. */
  file: string;
  /** Send the body as HTML (a plain-text copy is added). */
  html: boolean;
  /** Sender address; empty uses the SMTP login. */
  from: string;
  /** Secret holding the SMTP URL: "SMTP_URL" reads SECRET_SMTP_URL. */
  smtpSecret: string;
}

/** Finds every match of a pattern in the input and outputs them as a JSON list. */
export interface ExtractConfig {
  pattern: "emails" | "urls" | "numbers" | "custom";
  /** Regular expression for the custom pattern; its first group is used if it has one. */
  regex: string;
  caseSensitive: boolean;
  /** Drop repeated matches. */
  unique: boolean;
}

/** Sorts a JSON list by its items or one field. */
export interface SortConfig {
  /** Field to sort by (dot-separated); empty sorts by the items themselves. */
  field: string;
  order: "asc" | "desc";
  /** auto: numbers when every value is a number, otherwise text. */
  compareAs: "auto" | "text" | "number" | "date";
}

/** Keeps part of a JSON list. */
export interface LimitConfig {
  /** How many items to keep. */
  take: number;
  /** How many items to skip first. */
  skip: number;
  /** Count from the start or the end of the list. */
  from: "start" | "end";
}

/** Reduces a JSON list to one value, or one value per group. */
export interface AggregateConfig {
  operation: "count" | "sum" | "average" | "min" | "max" | "distinct";
  /** Field to aggregate (dot-separated); empty uses the items themselves. */
  field: string;
  /** Field to group by; empty gives one result for the whole list. */
  groupBy: string;
}

/** Converts between CSV text and a JSON list. */
export interface CsvConfig {
  /** parse: CSV text to a JSON list; format: a JSON list to CSV text. */
  direction: "parse" | "format";
  /** Field separator; \\t means a tab. */
  delimiter: string;
  /** The first row holds column names. */
  header: boolean;
}

/** The current time or a date from the input, shifted and formatted. */
export interface DateTimeConfig {
  source: "now" | "input";
  /** For JSON input: the field holding the date; empty reads the whole input. */
  field: string;
  /** Add (or, when negative, subtract) this many units. */
  shiftAmount: number;
  shiftUnit: "minutes" | "hours" | "days" | "weeks" | "months";
  format: "iso" | "date" | "time" | "datetime" | "weekday" | "unix";
  /** IANA time zone such as Europe/Oslo; empty uses the server's. */
  timeZone: string;
  /** Language for names of months and days, such as en-US or de-DE. */
  locale: string;
}

/** How a file's content goes through a run: as text, or in base64, for images, zips and other files. */
export type FileEncoding = (typeof FILE_ENCODINGS)[number];

/** Reads or writes files inside the app's files folder (data/files, or FILES_DIR). */
export interface FileConfig {
  action: "read" | "write" | "append" | "list";
  /** Path inside the files folder, such as reports/today.txt; for list, a folder (empty for the top). */
  path: string;
  /** What to write or append. */
  content: string;
  encoding: FileEncoding;
}

/** Calls an AWS service: S3 files, a Lambda function or an SQS queue. */
export interface AwsConfig {
  action: "s3-get" | "s3-put" | "s3-list" | "lambda-invoke" | "sqs-send";
  /** Such as us-east-1. */
  region: string;
  /** S3: the bucket. */
  bucket: string;
  /** S3: the object's key (path), or for s3-list the prefix (folder) to list; placeholders work. */
  key: string;
  /** s3-put: what to write; Lambda: the event (JSON); SQS: the message. Placeholders work. */
  content: string;
  /** s3-get and s3-put: how the file's content is passed on. */
  encoding: FileEncoding;
  /** Lambda: the function's name or ARN. */
  functionName: string;
  /** SQS: the queue's URL. */
  queueUrl: string;
  /** Secrets with the credentials ("AWS_ACCESS_KEY_ID" reads SECRET_AWS_ACCESS_KEY_ID). */
  accessKeySecret: string;
  secretKeySecret: string;
  /** Optional, for temporary credentials; empty for none. */
  sessionTokenSecret: string;
  /** Another address for every call, such as an S3-compatible service; empty for AWS itself. */
  endpoint: string;
}

/** Calls Google Cloud: Cloud Storage files, a Cloud Run service or function, or a Pub/Sub topic. */
export interface GcpConfig {
  action: "gcs-get" | "gcs-put" | "gcs-list" | "run-call" | "pubsub-publish";
  /** Cloud Storage: the bucket. */
  bucket: string;
  /** Cloud Storage: the object's name (path), or for gcs-list the folder to list; placeholders work. */
  object: string;
  /** gcs-put: what to write; run-call: the request body; Pub/Sub: the message. Placeholders work. */
  content: string;
  /** gcs-get and gcs-put: how the file's content is passed on. */
  encoding: FileEncoding;
  /** run-call: the service's or function's URL; placeholders work. */
  url: string;
  method: "POST" | "GET";
  /** Pub/Sub: the topic's name, or projects/<project>/topics/<name>. */
  topic: string;
  /** Secret holding the service account's JSON key ("GCP_SERVICE_ACCOUNT" reads SECRET_GCP_SERVICE_ACCOUNT). */
  keySecret: string;
  /** Another address for Cloud Storage and Pub/Sub calls, such as an emulator; empty for Google's. */
  endpoint: string;
}

/** Calls Azure: Blob Storage files, an Azure Function, or a Service Bus queue. */
export interface AzureConfig {
  action: "blob-get" | "blob-put" | "blob-list" | "function-call" | "servicebus-send";
  /** Blob Storage: the container. */
  container: string;
  /** Blob Storage: the blob's name (path), or for blob-list the folder to list; placeholders work. */
  blob: string;
  /** blob-put: what to write; function-call: the request body; Service Bus: the message. Placeholders work. */
  content: string;
  /** blob-get and blob-put: how the file's content is passed on. */
  encoding: FileEncoding;
  /** function-call: the function's URL; placeholders work. */
  url: string;
  method: "POST" | "GET";
  /** Service Bus: the queue (or topic) name. */
  queue: string;
  /** Secret with the storage account's connection string. */
  storageSecret: string;
  /** Secret with the Service Bus namespace's connection string. */
  serviceBusSecret: string;
  /** Secret with the function's key; empty for a function that needs none. */
  functionKeySecret: string;
}

/** Posts to X as a connected account, replies, or reads its mentions. */
export interface XConfig {
  /** The connected account, as "x:<id>". */
  account: string;
  action: "post" | "reply" | "mentions";
  /** The post's text; placeholders work. */
  text: string;
  /** An optional image or video: a path in the files folder, or an https:// address; placeholders work. */
  file: string;
  /** reply: the post to reply to, by id or address; placeholders work. */
  replyTo: string;
  /** mentions: how many to read (5 to 100). */
  maxResults: number;
}

/** Posts to a Facebook Page as a connected account, reads a post's comments, or replies to one. */
export interface FacebookConfig {
  /** The connected Meta account, as "meta:<id>". */
  account: string;
  /** The Page's id, one the account manages. */
  page: string;
  action: "post" | "comments" | "reply";
  /** The post's or reply's text; placeholders work. */
  message: string;
  /** An optional link to share with the post; placeholders work. */
  link: string;
  /** A photo or video to post instead of a link: a path in the files folder, or an https:// address. */
  file: string;
  /** comments: the post's id; placeholders work. */
  postId: string;
  /** reply: the comment's id, or a post's to comment on it; placeholders work. */
  commentId: string;
  /** comments: how many to read. */
  limit: number;
}

/** Publishes a photo or reel on an Instagram account linked to a connected Page, or reads or answers comments. */
export interface InstagramConfig {
  /** The connected Meta account, as "meta:<id>". */
  account: string;
  /** The id of the Page the Instagram account is linked to. */
  page: string;
  action: "image" | "reel" | "comments" | "reply";
  /**
   * The photo's or video's public https:// address, which Instagram fetches; a reel can also be a path in
   * the files folder. Placeholders work.
   */
  mediaUrl: string;
  /** The post's caption, or the reply's text; placeholders work. */
  caption: string;
  /** comments: the post's media id; placeholders work. */
  mediaId: string;
  /** reply: the comment's id; placeholders work. */
  commentId: string;
  /** comments: how many to read (at most 50). */
  limit: number;
}

/** Posts to a subreddit as a connected account, comments, or reads newest posts or a post's comments. */
export interface RedditConfig {
  /** The connected account, as "reddit:<id>". */
  account: string;
  action: "post" | "comment" | "new" | "comments";
  /** The subreddit's name, without r/. */
  subreddit: string;
  /** post: a text, a link or a picture. */
  kind: "self" | "link" | "image";
  /** Placeholders work in title, text, url and thingId. */
  title: string;
  /** A text post's or comment's text (Markdown). */
  text: string;
  /** A link post's address. */
  url: string;
  /** A picture post's picture: a path in the files folder, or an https:// address; placeholders work. */
  file: string;
  /** comment: the post (t3_…) or comment (t1_…) to reply to. comments: the post (t3_…, or its address). */
  thingId: string;
  /** new, comments: how many posts or comments to read (1 to 100). */
  limit: number;
}

/** Posts or comments on LinkedIn as a connected member, or as a company page they administer. */
export interface LinkedInConfig {
  /** The connected account, as "linkedin:<id>". */
  account: string;
  action: "post" | "comment";
  author: "person" | "organization";
  /** organization: the company page's numeric id. */
  organizationId: string;
  /** Placeholders work. */
  text: string;
  /** post: an optional image: a path in the files folder, or an https:// address; placeholders work. */
  file: string;
  /** comment: the post or comment to answer, by its address or URN; placeholders work. */
  replyTo: string;
  /** post: CONNECTIONS shows a member's post only to their connections. */
  visibility: "PUBLIC" | "CONNECTIONS";
}

/** Posts a video to TikTok from a public address, as a connected account. */
export interface TikTokConfig {
  /** The connected account, as "tiktok:<open id>". */
  account: string;
  /**
   * The video: a path in the files folder, or a public https:// address on a domain verified for the app.
   * Placeholders work.
   */
  videoUrl: string;
  /** The caption; placeholders work. */
  title: string;
  /** Until TikTok has reviewed the app, only SELF_ONLY works. */
  privacy: "SELF_ONLY" | "MUTUAL_FOLLOW_FRIENDS" | "FOLLOWER_OF_CREATOR" | "PUBLIC_TO_EVERYONE";
  disableComment: boolean;
}

/** Runs a read-only SQL query against Postgres or SQLite. */
export interface DatabaseConfig {
  engine: "postgres" | "sqlite";
  /** Postgres: secret holding the connection URL ("DATABASE_URL" reads SECRET_DATABASE_URL). */
  connectionSecret: string;
  /** SQLite: the database file, inside the files folder. */
  sqlitePath: string;
  /** The SQL. Values go in `params`, never into the SQL text. */
  query: string;
  /** One parameter per line, for $1, $2… (Postgres) or ? (SQLite). Placeholders work here. */
  params: string;
  maxRows: number;
}

/** Claude works on a task over several turns, calling tools, until it answers. */
export interface AgentConfig {
  /** The provider's id (Settings › Providers); empty for the app's default provider. */
  provider: string;
  model: string;
  /** Tried when the model is overloaded or no longer offered, after the node's retries; empty for none. */
  fallbackModel: string;
  system: string;
  /** The task; placeholders work. */
  task: string;
  effort: Effort;
  /** Output tokens per turn. */
  maxTokens: number;
  /** Most turns (requests to Claude) before it must answer. */
  maxTurns: number;
  /** Tools that run in this app, under its network rules. */
  httpTool: boolean;
  pageTool: boolean;
  gitTool: boolean;
  /** MCP servers whose tools the agent may use, by name in the MCP servers file. */
  mcpServers: string[];
  /** Of those, the servers whose tool calls wait for a person to approve each one. */
  mcpAsk: string[];
  /** Secret with the token git_read uses ("GITHUB_TOKEN" reads SECRET_GITHUB_TOKEN). */
  gitTokenSecret: string;
  /** A Phabricator (or Phorge) server git_read may also read from; empty for none. */
  phabricatorUrl: string;
  /** Secret with the Conduit API token for that server. */
  phabricatorTokenSecret: string;
  /**
   * The only hosts its HTTP and page tools may call, one per line: exact names, "host:port", or "*.example.com".
   * Empty allows what the app allows.
   */
  allowedHosts: string;
  /** Paths those tools may not call, with everything under them, one per line. */
  excludedPaths: string;
  /** The HTTP methods they may use, separated by commas; empty for any. */
  allowedMethods: string;
  /** The most requests they may make in one run of the node; 0 for no limit. */
  maxRequests: number;
  /** The most requests per second; 0 for no limit. */
  requestsPerSecond: number;
  /** Secrets with a test account's sign-in header each. The model only picks one by name. */
  accounts: string;
  /** Anthropic-hosted tools. */
  webSearch: boolean;
  webFetch: boolean;
  /** A worktree to work in, as the output of the Local repository node that prepared it; empty for none. */
  workspace: string;
  /** Whether it may change files there, rather than only read them. */
  editFiles: boolean;
  /** Whether it may run the repository's test commands, on the code as it changed it. */
  runTests: boolean;
  /** Commits its changes with this message when it's done; empty leaves them uncommitted. */
  commitMessage: string;
  /** Run once per item of a JSON list input, one at a time. */
  forEach: boolean;
}

/** Claude sorts the input into one of the listed categories, and the run takes that category's branch. */
export interface ClassifyConfig {
  /** The provider's id (Settings › Providers); empty for the app's default provider. */
  provider: string;
  model: string;
  /** Tried when the model is overloaded or no longer offered, after the node's retries; empty for none. */
  fallbackModel: string;
  /** What to classify; placeholders work. */
  text: string;
  /** One branch each, plus "other" when none fits. */
  categories: string[];
  /** Optional guidance, such as what each category means. */
  instructions: string;
  effort: Effort;
}

/** Sends a Telegram message as a bot, or reads the messages the bot received lately. */
export interface TelegramConfig {
  action: "send" | "updates";
  /** Secret holding the bot's token from @BotFather: "TELEGRAM_BOT_TOKEN" reads SECRET_TELEGRAM_BOT_TOKEN. */
  tokenSecret: string;
  /** The chat's id, or a public channel's @name; placeholders work. */
  chatId: string;
  /** The message; placeholders work. */
  text: string;
  /** A photo or other file, with the text as its caption: a path in the files folder, or an https:// address; placeholders work. */
  file: string;
  /** How Telegram reads formatting marks in the text. */
  parseMode: "none" | "MarkdownV2" | "HTML";
  /** An optional message id to reply to; placeholders work. */
  replyTo: string;
  /** Deliver without a sound. */
  silent: boolean;
  /** updates: how many to read (1 to 100). */
  limit: number;
}

/** Sends a WhatsApp message through the WhatsApp Business Platform (Cloud API). */
export interface WhatsAppConfig {
  /** Secret holding the access token: "WHATSAPP_TOKEN" reads SECRET_WHATSAPP_TOKEN. */
  tokenSecret: string;
  /** The id of the business phone number to send from (not the number itself). */
  phoneNumberId: string;
  /** The recipient's number with its country code; placeholders work. */
  to: string;
  /** Free text works only within 24 hours of the person's last message; templates work any time. */
  mode: "text" | "template";
  /** text: the message; placeholders work. */
  text: string;
  /** text: a file to send, with the text as its caption; template: its header's picture, video or document. */
  file: string;
  /** template: the approved template's name. */
  template: string;
  /** template: its language code, such as en_US. */
  language: string;
  /** template: the values of its body placeholders, one per line, in order; placeholders work. */
  params: string;
  /** template: the value of its text header's placeholder, if it has one. */
  headerText: string;
  /** template: one line per button, in order: "url: <ending>", "reply: <payload>", or empty for none. */
  buttons: string;
}

/** Sends a Viber message as a bot to people subscribed to it. */
export interface ViberConfig {
  /** Secret holding the bot's token: "VIBER_TOKEN" reads SECRET_VIBER_TOKEN. */
  tokenSecret: string;
  /** Receiver ids, one per line; more than one sends a broadcast. Placeholders work. */
  receivers: string;
  /** The message; placeholders work. */
  text: string;
  /** A file to send, by its public https:// address, which Viber fetches; placeholders work. */
  file: string;
  /** The name shown as the sender, up to 28 characters. */
  senderName: string;
}

/** Sends a Messenger message from a Facebook Page, or lists the Page's conversations. */
export interface MessengerConfig {
  /** The connected Meta account, as "meta:<id>". */
  account: string;
  /** The Page's id, one the account manages. */
  page: string;
  action: "send" | "conversations";
  /** send: the person's id for this Page (a page-scoped id); placeholders work. */
  recipient: string;
  /** send: the message; placeholders work. */
  text: string;
  /** send: a file, sent as a message of its own before the text. */
  file: string;
  /**
   * Outside 24 hours since the person last wrote, a message needs a tag saying what it is, and may only be
   * that kind of message.
   */
  tag: "none" | "HUMAN_AGENT" | "ACCOUNT_UPDATE" | "CONFIRMED_EVENT_UPDATE" | "POST_PURCHASE_UPDATE";
  /** conversations: how many to list (1 to 100). */
  limit: number;
}

/** Finds the items of a list most like a query, by their embeddings from an OpenAI-compatible or Gemini provider. */
export interface EmbeddingsConfig {
  /** The provider's id; it must make embeddings (an OpenAI-compatible API or Gemini). */
  provider: string;
  /** The embedding model; empty for the provider kind's usual one. */
  model: string;
  /** What to compare the items with; placeholders work. */
  query: string;
  /** The items: a JSON list, or one per line; placeholders work. */
  items: string;
  /** For a list of objects, the field whose text is compared; empty compares the whole object. */
  field: string;
  /** How many of the closest items to output. */
  topK: number;
}

/** Runs another saved workflow as one step. */
export interface CallConfig {
  /** Id of the saved workflow to run. */
  workflowId: string;
  /** Its run input; placeholders work. */
  input: string;
  /** Run once per item of a JSON list input. */
  forEach: boolean;
}

export interface NodeConfigMap {
  trigger: TriggerConfig;
  classify: ClassifyConfig;
  embeddings: EmbeddingsConfig;
  agent: AgentConfig;
  claude: ClaudeConfig;
  http: HttpConfig;
  email: EmailConfig;
  teams: TeamsConfig;
  discord: DiscordConfig;
  slack: SlackConfig;
  git: GitConfig;
  repository: RepositoryConfig;
  rss: RssConfig;
  mcp: McpConfig;
  browser: BrowserConfig;
  code: CodeConfig;
  template: TemplateConfig;
  call: CallConfig;
  approval: ApprovalConfig;
  switch: SwitchConfig;
  condition: ConditionConfig;
  split: SplitConfig;
  extract: ExtractConfig;
  json: JsonConfig;
  wait: WaitConfig;
  merge: MergeConfig;
  database: DatabaseConfig;
  aws: AwsConfig;
  gcp: GcpConfig;
  azure: AzureConfig;
  x: XConfig;
  facebook: FacebookConfig;
  instagram: InstagramConfig;
  reddit: RedditConfig;
  linkedin: LinkedInConfig;
  tiktok: TikTokConfig;
  telegram: TelegramConfig;
  whatsapp: WhatsAppConfig;
  viber: ViberConfig;
  messenger: MessengerConfig;
  file: FileConfig;
  datetime: DateTimeConfig;
  csv: CsvConfig;
  aggregate: AggregateConfig;
  limit: LimitConfig;
  sort: SortConfig;
  filter: FilterConfig;
  output: OutputConfig;
}

export type NodeKind = keyof NodeConfigMap;

/** Data of one node kind. */
export interface NodeDataOf<K extends NodeKind> {
  kind: K;
  label: string;
  config: NodeConfigMap[K];
  /** When the node fails, send the error message down an "error" output instead of stopping the run. */
  errorBranch?: boolean;
  /** When the node fails, go on with the error message as its output. Not for nodes that pick a branch. */
  goOnAfterFailure?: boolean;
  [key: string]: unknown;
}

/**
 * Node data, as a union over node kinds: checking `data.kind` tells TypeScript which settings
 * `data.config` holds, so no casts are needed.
 */
export type WorkflowNodeData = { [K in NodeKind]: NodeDataOf<K> }[NodeKind];

/** What a run does when a node fails: stop, go down its error branch, or go on with the error as its output. */
export type FailureChoice = "stop" | "branch" | "go-on";

/** One output of a branching node: the handle id connections attach to, and its label on the canvas. */
export interface Branch {
  id: string;
  label: string;
}
