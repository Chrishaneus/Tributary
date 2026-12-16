import {
  issueNumber,
  json,
  need,
  out,
  type Call,
  type GitProvider,
  type GitRequest,
} from "#lib/server/nodes/git/common.ts";

function calls(r: GitRequest): Call[] {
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

/** Compact output: the file text, or small JSON for issues and pull requests. */
function shape(r: GitRequest, replies: string[]): string {
  if (r.action === "get-file") return replies[0];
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

export const github: GitProvider = {
  name: "GitHub",
  defaultBaseUrl: "https://api.github.com",
  accept: "application/vnd.github+json",
  authHeaders: (token) => ({ Authorization: `Bearer ${token}` }),
  calls,
  shape,
};
