import type { GitConfig } from "#lib/shared/types.ts";
import { guardedFetch, type NetPolicy } from "#lib/server/security/network-guard.ts";
import { fillSecrets } from "#lib/server/security/secrets.ts";

/** The fields of a Git node after placeholders are filled in. */
export type GitRequest = Pick<GitConfig, "provider" | "action"> & {
  baseUrl: string;
  repo: string;
  path: string;
  ref: string;
  number: string;
  title: string;
  body: string;
  /** Name of the secret holding the token (read from SECRET_<name>); empty for no token. */
  tokenSecret: string;
};

const DEFAULT_BASE = { github: "https://api.github.com", gitlab: "https://gitlab.com/api/v4" } as const;

interface Call {
  method: "GET" | "POST";
  path: string;
  body?: unknown;
  accept?: string;
}

function need(value: string, what: string): string {
  if (!value.trim()) throw new Error(`Enter ${what}.`);
  return value.trim();
}

const issueNumber = (n: string) => {
  const value = need(n, "the issue or pull request number");
  if (!/^\d+$/.test(value)) throw new Error(`"${value}" isn't an issue or pull request number.`);
  return value;
};

/** The API calls for an action, per provider. */
function githubCalls(r: GitRequest): Call[] {
  const repo = need(r.repo, "the repository as owner/name");
  const base = `/repos/${repo}`;
  switch (r.action) {
    case "get-file": {
      const path = need(r.path, "the file path").split("/").map(encodeURIComponent).join("/");
      const ref = r.ref.trim() ? `?ref=${encodeURIComponent(r.ref.trim())}` : "";
      return [{ method: "GET", path: `${base}/contents/${path}${ref}`, accept: "application/vnd.github.raw+json" }];
    }
    case "list-issues":
      return [{ method: "GET", path: `${base}/issues?state=open&per_page=30` }];
    case "get-pr": {
      const n = issueNumber(r.number);
      return [
        { method: "GET", path: `${base}/pulls/${n}` },
        { method: "GET", path: `${base}/pulls/${n}`, accept: "application/vnd.github.diff" },
      ];
    }
    case "create-issue":
      return [{ method: "POST", path: `${base}/issues`, body: { title: need(r.title, "a title"), body: r.body } }];
    case "comment":
      return [
        {
          method: "POST",
          path: `${base}/issues/${issueNumber(r.number)}/comments`,
          body: { body: need(r.body, "the comment") },
        },
      ];
  }
}

function gitlabCalls(r: GitRequest): Call[] {
  const project = `/projects/${encodeURIComponent(need(r.repo, "the project as group/name"))}`;
  switch (r.action) {
    case "get-file": {
      const path = encodeURIComponent(need(r.path, "the file path"));
      return [
        {
          method: "GET",
          path: `${project}/repository/files/${path}/raw?ref=${encodeURIComponent(r.ref.trim() || "HEAD")}`,
        },
      ];
    }
    case "list-issues":
      return [{ method: "GET", path: `${project}/issues?state=opened&per_page=30` }];
    case "get-pr":
      return [{ method: "GET", path: `${project}/merge_requests/${issueNumber(r.number)}/changes` }];
    case "create-issue":
      return [
        { method: "POST", path: `${project}/issues`, body: { title: need(r.title, "a title"), description: r.body } },
      ];
    case "comment":
      return [
        {
          method: "POST",
          path: `${project}/issues/${issueNumber(r.number)}/notes`,
          body: { body: need(r.body, "the comment") },
        },
      ];
  }
}

/** Shapes the provider's reply into compact output: text for files and diffs, small JSON otherwise. */
function shape(r: GitRequest, replies: string[]): string {
  const json = (text: string) => JSON.parse(text) as Record<string, unknown> & Record<string, unknown>[];
  const out = (value: unknown) => JSON.stringify(value, null, 2);
  if (r.action === "get-file") return replies[0];

  if (r.provider === "github") {
    const data = json(replies[0]);
    switch (r.action) {
      case "list-issues":
        return out(
          (data as unknown as Record<string, unknown>[]).map((i) => ({
            number: i.number,
            title: i.title,
            url: i.html_url,
            author: (i.user as { login?: string } | null)?.login,
            labels: ((i.labels as { name: string }[]) ?? []).map((l) => l.name),
            pullRequest: Boolean(i.pull_request),
          })),
        );
      case "get-pr":
        return out({
          number: data.number,
          title: data.title,
          body: data.body,
          author: (data.user as { login?: string } | null)?.login,
          url: data.html_url,
          state: data.state,
          diff: replies[1],
        });
      case "create-issue":
        return out({ number: data.number, url: data.html_url });
      case "comment":
        return out({ url: data.html_url });
    }
  }

  const data = json(replies[0]);
  switch (r.action) {
    case "list-issues":
      return out(
        (data as unknown as Record<string, unknown>[]).map((i) => ({
          number: i.iid,
          title: i.title,
          url: i.web_url,
          author: (i.author as { username?: string } | null)?.username,
          labels: i.labels,
        })),
      );
    case "get-pr":
      return out({
        number: data.iid,
        title: data.title,
        body: data.description,
        author: (data.author as { username?: string } | null)?.username,
        url: data.web_url,
        state: data.state,
        diff: ((data.changes as { new_path: string; diff: string }[]) ?? [])
          .map((c) => `--- ${c.new_path}\n${c.diff}`)
          .join("\n"),
      });
    case "create-issue":
      return out({ number: data.iid, url: data.web_url });
    case "comment":
      return out({ id: data.id });
  }
}

const WRITES = new Set<GitRequest["action"]>(["create-issue", "comment"]);

/** The token, if one is set. Reading works without one (public repositories); writing doesn't. */
function readToken(r: GitRequest): string {
  const name = r.tokenSecret.trim();
  if (!name) return "";
  try {
    return fillSecrets(`{{secret.${name}}}`);
  } catch (err) {
    if (WRITES.has(r.action)) throw err;
    return "";
  }
}

/** Runs a Git node: calls the GitHub or GitLab API and returns compact results. */
export async function runGit(
  r: GitRequest,
  signal: AbortSignal,
  policy: NetPolicy,
): Promise<{ text: string; meta: Record<string, unknown> }> {
  const base = (r.baseUrl.trim() || DEFAULT_BASE[r.provider]).replace(/\/+$/, "");
  const token = readToken(r);
  const calls = r.provider === "github" ? githubCalls(r) : gitlabCalls(r);

  const replies: string[] = [];
  for (const call of calls) {
    const headers: Record<string, string> = {
      Accept: call.accept ?? (r.provider === "github" ? "application/vnd.github+json" : "application/json"),
      "User-Agent": "ai-workflow-automation",
    };
    if (token) {
      if (r.provider === "github") headers.Authorization = `Bearer ${token}`;
      else headers["PRIVATE-TOKEN"] = token;
    }
    if (call.body !== undefined) headers["Content-Type"] = "application/json";
    const res = await guardedFetch(
      base + call.path,
      { method: call.method, headers, body: call.body === undefined ? undefined : JSON.stringify(call.body), signal },
      policy,
    );
    const text = await res.text();
    if (!res.ok) {
      const hint =
        res.status === 401 || res.status === 403
          ? " Check the token and its permissions."
          : res.status === 404
            ? " Check the repository, path or number (private repositories need a token)."
            : "";
      throw new Error(
        `${r.provider === "github" ? "GitHub" : "GitLab"} answered ${res.status}.${hint} ${text.slice(0, 200)}`,
      );
    }
    replies.push(text);
  }
  return { text: shape(r, replies), meta: { provider: r.provider, action: r.action } };
}
