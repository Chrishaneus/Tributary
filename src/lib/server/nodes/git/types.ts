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
