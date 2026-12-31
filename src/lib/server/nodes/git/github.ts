import { issueNumber, json, need, needSomeChange, out } from "#lib/server/nodes/git/common.ts";
import type { GitProvider, GitRun } from "#lib/server/nodes/git/types.ts";

/** A pull request in the node's output. */
function pullRequest(data: Record<string, unknown>) {
  return {
    number: data.number,
    title: data.title,
    url: data.html_url,
    state: data.state,
    draft: data.draft,
    sourceBranch: (data.head as { ref?: string } | null)?.ref,
    targetBranch: (data.base as { ref?: string } | null)?.ref,
  };
}

async function run({ request: r, send }: GitRun): Promise<string> {
  const repo = `/repos/${need(r.repo, "the repository as owner/name")}`;
  switch (r.action) {
    case "get-file": {
      const path = need(r.path, "the file path").split("/").map(encodeURIComponent).join("/");
      const ref = r.ref.trim() ? `?ref=${encodeURIComponent(r.ref.trim())}` : "";
      // The file text, as it is.
      return send({ method: "GET", path: `${repo}/contents/${path}${ref}`, accept: "application/vnd.github.raw+json" });
    }
    case "list-issues": {
      const issues = json(await send({ method: "GET", path: `${repo}/issues?state=open&per_page=30` }));
      return out(
        (issues as unknown as Record<string, unknown>[]).map((i) => ({
          number: i.number,
          title: i.title,
          url: i.html_url,
          author: (i.user as { login?: string } | null)?.login,
          labels: ((i.labels as { name: string }[]) ?? []).map((l) => l.name),
          pullRequest: Boolean(i.pull_request),
        })),
      );
    }
    case "get-pr": {
      const n = issueNumber(r.number);
      const data = json(await send({ method: "GET", path: `${repo}/pulls/${n}` }));
      const diff = await send({ method: "GET", path: `${repo}/pulls/${n}`, accept: "application/vnd.github.diff" });
      return out({
        number: data.number,
        title: data.title,
        body: data.body,
        author: (data.user as { login?: string } | null)?.login,
        url: data.html_url,
        state: data.state,
        diff,
      });
    }
    case "create-issue": {
      const body = { title: need(r.title, "a title"), body: r.body };
      const data = json(await send({ method: "POST", path: `${repo}/issues`, body }));
      return out({ number: data.number, url: data.html_url });
    }
    case "comment":
    case "comment-pr": {
      // A pull request is an issue too, so both comment through the issue's comments.
      const body = { body: need(r.body, "the comment") };
      const data = json(await send({ method: "POST", path: `${repo}/issues/${issueNumber(r.number)}/comments`, body }));
      return out({ url: data.html_url });
    }
    case "merge-pr": {
      const n = issueNumber(r.number);
      const body = { merge_method: r.mergeMethod, ...(r.title.trim() ? { commit_title: r.title.trim() } : {}) };
      const data = json(await send({ method: "PUT", path: `${repo}/pulls/${n}/merge`, body }));
      return out({ number: Number(n), merged: data.merged, sha: data.sha, message: data.message });
    }
    case "create-pr": {
      const head = need(r.sourceBranch, "the branch with the changes");
      const title = need(r.title, "a title");

      // GitHub needs the target branch, so look up the default branch when none is given.
      const base =
        r.targetBranch.trim() || String(json(await send({ method: "GET", path: repo })).default_branch ?? "");
      const body = { title, head, base, body: r.body, draft: r.draft };
      return out(pullRequest(json(await send({ method: "POST", path: `${repo}/pulls`, body }))));
    }
    case "update-pr": {
      const n = issueNumber(r.number);
      needSomeChange(r);

      // Only what was filled in changes.
      const body = {
        ...(r.title.trim() ? { title: r.title.trim() } : {}),
        ...(r.body.trim() ? { body: r.body } : {}),
        ...(r.targetBranch.trim() ? { base: r.targetBranch.trim() } : {}),
        ...(r.state ? { state: r.state === "close" ? "closed" : "open" } : {}),
      };

      return out(pullRequest(json(await send({ method: "PATCH", path: `${repo}/pulls/${n}`, body }))));
    }
  }
}

export const github: GitProvider = {
  name: "GitHub",
  defaultBaseUrl: "https://api.github.com",
  accept: "application/vnd.github+json",
  authHeaders: (token) => ({ Authorization: `Bearer ${token}` }),
  run,
};
