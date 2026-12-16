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

/** Compact output: the file text, or small JSON for issues and merge requests. */
function shape(r: GitRequest, replies: string[]): string {
  if (r.action === "get-file") return replies[0];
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

export const gitlab: GitProvider = {
  name: "GitLab",
  defaultBaseUrl: "https://gitlab.com/api/v4",
  accept: "application/json",
  authHeaders: (token) => ({ "PRIVATE-TOKEN": token }),
  calls,
  shape,
};
