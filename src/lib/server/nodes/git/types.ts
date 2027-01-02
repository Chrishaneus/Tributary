import type { GitConfig, GitProviderName } from "#lib/common/types";

/** The fields of a Git node after placeholders are filled in. */
export type GitRequest = Pick<GitConfig, "provider" | "action" | "draft" | "state" | "mergeMethod"> & {
  baseUrl: string;
  repo: string;
  path: string;
  ref: string;
  number: string;
  title: string;
  body: string;
  sourceBranch: string;
  targetBranch: string;
  diff: string;
  testPlan: string;
  since: string;
  /** Name of the secret holding the token (read from SECRET_<name>); empty for no token. */
  tokenSecret: string;
};

/** A request whose provider is known. */
export type ResolvedGitRequest = GitRequest & {
  provider: GitProviderName;
  /** get-run on GitLab: the number is one job's, not the pipeline's. */
  isJob?: boolean;
};

/** A Git server that addresses may belong to. */
export interface GitServer {
  /** With its port, if it has one of its own. */
  host: string;
  provider: GitProviderName;
  tokenSecret: string;
  /** The API base URL. */
  api: string;
}

/** What an address is about. */
export interface GitPlace {
  server: GitServer;
  /** Empty when the address names none, as Phabricator's tasks and revisions do. */
  repo: string;
  kind?: "issue" | "request" | "run" | "job";
  /** Empty for a repository's own page. */
  number: string;
}

/** What an address is about, apart from its server. */
export type GitTarget = Omit<GitPlace, "server">;

/** A pull request, merge request or revision that mentions an issue. */
export interface LinkedRequest {
  number: unknown;
  title: unknown;
  url: unknown;
  state: "open" | "merged" | "closed";
  draft: boolean;
}

/** A CI run in the node's output. */
export interface CiRun {
  number: unknown;
  url: unknown;
  /** "failure" and "success", or the provider's own word for anything else. */
  status: string;
  branch: string;
  /** The repository's address. */
  repository: string;
  /** The repository the branch is in, when that's another one. */
  fork: string;
  /** The jobs that failed; the first few with the end of their log. */
  failed: {
    name: string;
    steps: string[];
    log: string;
  }[];
}

/** One API request: method, path below the API base URL, and an optional JSON or form body. */
export interface Call {
  method: "GET" | "POST" | "PUT" | "PATCH";
  path: string;
  body?: unknown;
  /** Sent as application/x-www-form-urlencoded instead of a JSON body. */
  form?: URLSearchParams;
  accept?: string;
  /** Only the end of the reply is needed, however long it is, as with logs. */
  onlyEnd?: boolean;
}

/** Sends one call and returns the reply text; throws with a clear message if it fails. */
export type Send = (call: Call) => Promise<string>;

/** One Git node's run, as a provider gets it. */
export interface GitRun {
  request: ResolvedGitRequest;
  send: Send;
  token: string;
  /** The API base URL the calls go to, without a trailing slash. */
  base: string;
}

/** What each provider (GitHub, GitLab, Phabricator) supplies to the Git node. */
export interface GitProvider {
  /** Shown in error messages. */
  name: string;
  /** Empty when the provider has no public server, so the node must give one. */
  defaultBaseUrl: string;
  /** Accept header for calls that don't set their own. */
  accept: string;
  /** Headers that carry the token. Providers that send it in the body leave this out. */
  authHeaders?: (token: string) => Record<string, string>;
  /** Runs the action with as many calls as it needs and returns the node's output. */
  run: (run: GitRun) => Promise<string>;
}

/** The server a node works on. */
export interface Phabricator {
  /** Calls a Conduit method. */
  call: (method: string, params: Record<string, unknown>) => Promise<Record<string, unknown>>;
  /** The web address of a task or revision, by its name. */
  url: (name: string) => string;
}

// The fields used of GitHub's replies. Fields it may leave out or send as null say so.

export interface GithubUser {
  login?: string;
}

export interface GithubIssue {
  number: number;
  title: string;
  body: string | null;
  html_url: string;
  state: string;
  draft?: boolean;
  user: GithubUser | null;
  labels?: { name: string }[];
  /** Only there when the issue is a pull request. */
  pull_request?: { merged_at?: string | null };
}

export interface GithubComment {
  user: GithubUser | null;
  body: string;
  html_url: string;
}

export interface GithubPullRequest {
  number: number;
  title: string;
  body: string | null;
  html_url: string;
  state: string;
  draft: boolean;
  user: GithubUser | null;
  head: { ref?: string } | null;
  base: { ref?: string } | null;
}

export interface GithubTimelineEvent {
  event: string;
  source?: { issue?: GithubIssue };
}

export interface GithubMerged {
  merged: boolean;
  sha: string;
  message: string;
}

export interface GithubWorkflowRun {
  id: number;
  html_url: string;
  status: string;
  conclusion: string | null;
  head_branch: string | null;
  repository: {
    full_name: string;
    html_url: string;
  };
  /** Null when the fork was deleted. */
  head_repository: { full_name: string } | null;
}

export interface GithubJob {
  id: number;
  name: string;
  conclusion: string;
  steps?: {
    name: string;
    conclusion: string;
  }[];
}

// The fields used of GitLab's replies. Fields it may leave out or send as null say so.

export interface GitlabUser {
  username?: string;
}

export interface GitlabIssue {
  iid: number;
  title: string;
  description: string | null;
  web_url: string;
  state: string;
  author: GitlabUser | null;
  labels: string[];
}

export interface GitlabNote {
  id: number;
  author: GitlabUser | null;
  body: string;
  /** Written by GitLab itself. */
  system: boolean;
}

export interface GitlabMergeRequest {
  iid: number;
  title: string;
  description: string | null;
  web_url: string;
  state: string;
  author: GitlabUser | null;
  labels: string[];
  draft?: boolean;
  /** What older servers call a draft. */
  work_in_progress?: boolean;
  source_branch: string;
  target_branch: string;
  source_project_id: number;
  target_project_id: number;
  merged_at: string | null;
  detailed_merge_status?: string;
  /** From before detailed_merge_status. */
  merge_status?: string;
}

export interface GitlabMergeRequestChanges extends GitlabMergeRequest {
  /** Null until GitLab has worked out the diff. */
  prepared_at?: string | null;
  changes?: {
    new_path: string;
    diff: string;
  }[];
}

export interface GitlabMergedRequest extends GitlabMergeRequest {
  merge_commit_sha?: string | null;
  squash_commit_sha?: string | null;
  sha?: string | null;
}

export interface GitlabPipeline {
  id: number;
  web_url: string;
  status: string;
  ref: string | null;
}

export interface GitlabJob {
  id: number;
  name: string;
  stage: string;
  allow_failure: boolean;
}

export interface GitlabRelease {
  _links?: { self?: string };
}

/** What Phabricator answers to any call. A failed one has error_code set, also with status 200. */
export interface ConduitReply {
  result: Record<string, unknown>;
  error_code?: string | null;
  error_info?: string | null;
}
