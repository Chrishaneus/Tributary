import type { ActionKind, ActionOption } from "#lib/client/nodes/types.ts";
import type {
  GitConfig,
  NodeConfigMap,
  WorkflowNodeData,
} from "#lib/common/types";

/** What each of these nodes can do, in the order their Action setting lists it. Git's depend on the provider; see gitActions. */
export const ACTION_OPTIONS: {
  [K in Exclude<ActionKind, "git">]: ActionOption<NodeConfigMap[K]["action"]>[];
} = {
  browser: [
    { value: "text", label: "The page's text" },
    { value: "html", label: "The page's HTML" },
    { value: "selector", label: "Text of matching elements" },
    { value: "links", label: "The page's links" },
  ],
  file: [
    { value: "read", label: "Read a file" },
    { value: "write", label: "Write a file (replace it)" },
    { value: "append", label: "Add to the end of a file" },
    { value: "list", label: "List a folder" },
  ],
  aws: [
    { value: "s3-get", label: "S3: read a file" },
    { value: "s3-put", label: "S3: write a file (replace it)" },
    { value: "s3-list", label: "S3: list a folder" },
    { value: "lambda-invoke", label: "Lambda: call a function" },
    { value: "sqs-send", label: "SQS: send a message" },
  ],
  gcp: [
    { value: "gcs-get", label: "Cloud Storage: read a file" },
    { value: "gcs-put", label: "Cloud Storage: write a file (replace it)" },
    { value: "gcs-list", label: "Cloud Storage: list a folder" },
    { value: "run-call", label: "Call a Cloud Run service or function" },
    { value: "pubsub-publish", label: "Pub/Sub: publish a message" },
  ],
  azure: [
    { value: "blob-get", label: "Blob Storage: read a file" },
    { value: "blob-put", label: "Blob Storage: write a file (replace it)" },
    { value: "blob-list", label: "Blob Storage: list a folder" },
    { value: "function-call", label: "Call an Azure Function" },
    { value: "servicebus-send", label: "Service Bus: send a message" },
  ],
  teams: [
    { value: "channel", label: "Post to a channel" },
    { value: "reply", label: "Reply in a channel thread" },
    { value: "chat", label: "Send to a chat" },
    { value: "read-channel", label: "Read a channel's messages" },
    { value: "read-chat", label: "Read a chat's messages" },
    { value: "list", label: "List teams, channels and chats" },
  ],
  telegram: [
    { value: "send", label: "Send a message" },
    { value: "updates", label: "Read recent messages" },
  ],
  messenger: [
    { value: "send", label: "Send a message" },
    { value: "conversations", label: "List the Page's conversations" },
  ],
  facebook: [
    { value: "post", label: "Post to the Page" },
    { value: "comments", label: "Read a post's comments" },
    { value: "reply", label: "Reply to a comment" },
  ],
  instagram: [
    { value: "image", label: "Publish a photo" },
    { value: "reel", label: "Publish a reel (video)" },
    { value: "comments", label: "Read a post's comments" },
    { value: "reply", label: "Reply to a comment" },
  ],
  x: [
    { value: "post", label: "Post" },
    { value: "reply", label: "Reply to a post" },
    { value: "mentions", label: "Read recent mentions" },
  ],
  reddit: [
    { value: "post", label: "Submit a post" },
    { value: "comment", label: "Comment on a post or comment" },
    { value: "new", label: "Read a subreddit's new posts" },
    { value: "comments", label: "Read a post's comments" },
  ],
  linkedin: [
    { value: "post", label: "Post" },
    { value: "comment", label: "Comment on a post or comment" },
  ],
  repository: [
    { value: "list", label: "List the repositories" },
    { value: "prepare", label: "Prepare a branch" },
    { value: "test", label: "Run the tests" },
    { value: "diff", label: "Get the changes" },
    { value: "commit", label: "Commit" },
    { value: "push", label: "Push the branch" },
    { value: "remove", label: "Remove the worktree" },
  ],
  mcp: [
    { value: "tool", label: "Call a tool" },
    { value: "resource", label: "Read a resource" },
    { value: "prompt", label: "Get a prompt" },
  ],
};

/** What a pull request is called on each provider. */
export const GIT_REQUEST: Record<GitConfig["provider"], string> = {
  github: "pull request",
  gitlab: "merge request",
  phabricator: "revision",
  auto: "pull request",
};

/** What a Git node can do on a provider. */
export function gitActions(provider: GitConfig["provider"]): ActionOption<GitConfig["action"]>[] {
  if (provider === "phabricator") {
    return [
      { value: "list-issues", label: "List open tasks" },
      { value: "get-issue", label: "Get a task" },
      { value: "get-pr", label: "Get a revision" },
      { value: "create-issue", label: "Create a task" },
      { value: "comment", label: "Comment on a task or revision" },
      { value: "create-pr", label: "Create a revision" },
      { value: "update-pr", label: "Update a revision" },
      { value: "list-merged", label: "List landed revisions" },
    ];
  }

  const request = GIT_REQUEST[provider];

  return [
    { value: "get-file", label: "Read a file" },
    { value: "list-issues", label: "List open issues" },
    { value: "get-issue", label: "Get an issue" },
    { value: "get-pr", label: `Get a ${request}` },
    { value: "create-issue", label: "Create an issue" },
    { value: "comment", label: "Comment on an issue" },
    { value: "comment-pr", label: `Comment on a ${request}` },
    { value: "create-pr", label: `Create a ${request}` },
    { value: "update-pr", label: `Update a ${request}` },
    { value: "merge-pr", label: `Merge a ${request}` },
    { value: "list-merged", label: `List merged ${request}s` },
    { value: "get-run", label: "Get a CI run" },
    { value: "create-release", label: "Create a release" },
  ];
}

/** What a node is set to do, such as "List open issues"; undefined for kinds that only do one thing. */
export function actionLabel(data: WorkflowNodeData): string | undefined {
  if (!("action" in data.config)) {
    return undefined;
  }

  // Teams' other actions need a connected account; a webhook only posts.
  if (data.kind === "teams" && data.config.via === "webhook") {
    return "Post to a channel";
  }

  const { action } = data.config;
  const options: ActionOption<string>[] =
    data.kind === "git" ? gitActions(data.config.provider) : ACTION_OPTIONS[data.kind as keyof typeof ACTION_OPTIONS];

  return options.find((option) => option.value === action)?.label;
}
