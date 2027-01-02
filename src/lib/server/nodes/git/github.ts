import { MAX_COMMENTS, issueNumber, json, need, needSomeChange, out } from "#lib/server/nodes/git/common.ts";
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

async function run({
  request,
  send,
}: GitRun): Promise<string> {
  const repo = `/repos/${need(request.repo, "the repository as owner/name")}`;
  switch (request.action) {
    case "get-file": {
      const path = need(request.path, "the file path").split("/").map(encodeURIComponent).join("/");
      const ref = request.ref.trim() ? `?ref=${encodeURIComponent(request.ref.trim())}` : "";

      // The file text, as it is.
      return send({
        method: "GET",
        path: `${repo}/contents/${path}${ref}`,
        accept: "application/vnd.github.raw+json",
      });
    }
    case "list-issues": {
      const issues = json(
        await send({
          method: "GET",
          path: `${repo}/issues?state=open&per_page=30`,
        }),
      );
      return out(
        (issues as unknown as Record<string, unknown>[]).map((issue) => ({
          number: issue.number,
          title: issue.title,
          url: issue.html_url,
          author: (issue.user as { login?: string } | null)?.login,
          labels: ((issue.labels as { name: string }[]) ?? []).map((label) => label.name),
          pullRequest: Boolean(issue.pull_request),
        })),
      );
    }
    case "get-issue": {
      const path = `${repo}/issues/${issueNumber(request.number)}`;
      const data = json(
        await send({
          method: "GET",
          path,
        }),
      );
      const comments = json(
        await send({
          method: "GET",
          path: `${path}/comments?per_page=${MAX_COMMENTS}`,
        }),
      ) as unknown as Record<string, unknown>[];
      const author = (from: Record<string, unknown>) => (from.user as { login?: string } | null)?.login;

      return out({
        number: data.number,
        title: data.title,
        body: data.body,
        author: author(data),
        url: data.html_url,
        state: data.state,
        labels: ((data.labels as { name: string }[]) ?? []).map((label) => label.name),
        comments: comments.map((comment) => ({ author: author(comment), body: comment.body })),
      });
    }
    case "get-pr": {
      const number = issueNumber(request.number);
      const data = json(
        await send({
          method: "GET",
          path: `${repo}/pulls/${number}`,
        }),
      );
      const diff = await send({
        method: "GET",
        path: `${repo}/pulls/${number}`,
        accept: "application/vnd.github.diff",
      });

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
      const body = { title: need(request.title, "a title"), body: request.body };
      const data = json(
        await send({
          method: "POST",
          path: `${repo}/issues`,
          body,
        }),
      );

      return out({
        number: data.number,
        url: data.html_url,
      });
    }
    case "comment":
    case "comment-pr": {
      // A pull request is an issue too, so both comment through the issue's comments.
      const body = { body: need(request.body, "the comment") };
      const data = json(
        await send({
          method: "POST",
          path: `${repo}/issues/${issueNumber(request.number)}/comments`,
          body,
        }),
      );

      return out({ url: data.html_url });
    }
    case "merge-pr": {
      const number = issueNumber(request.number);
      const body = {
        merge_method: request.mergeMethod,
        ...(request.title.trim() ? { commit_title: request.title.trim() } : {}),
      };
      const data = json(
        await send({
          method: "PUT",
          path: `${repo}/pulls/${number}/merge`,
          body,
        }),
      );

      return out({
        number: Number(number),
        merged: data.merged,
        sha: data.sha,
        message: data.message,
      });
    }
    case "create-pr": {
      const head = need(request.sourceBranch, "the branch with the changes");
      const title = need(request.title, "a title");

      // GitHub needs the target branch, so look up the default branch when none is given.
      const base =
        request.targetBranch.trim() ||
        String(
          json(
            await send({
              method: "GET",
              path: repo,
            }),
          ).default_branch ?? "",
        );
      const body = { title, head, base, body: request.body, draft: request.draft };

      return out(
        pullRequest(
          json(
            await send({
              method: "POST",
              path: `${repo}/pulls`,
              body,
            }),
          ),
        ),
      );
    }
    case "update-pr": {
      const number = issueNumber(request.number);

      needSomeChange(request);

      // Only what was filled in changes.
      const body = {
        ...(request.title.trim() ? { title: request.title.trim() } : {}),
        ...(request.body.trim() ? { body: request.body } : {}),
        ...(request.targetBranch.trim() ? { base: request.targetBranch.trim() } : {}),
        ...(request.state ? { state: request.state === "close" ? "closed" : "open" } : {}),
      };

      return out(
        pullRequest(
          json(
            await send({
              method: "PATCH",
              path: `${repo}/pulls/${number}`,
              body,
            }),
          ),
        ),
      );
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
