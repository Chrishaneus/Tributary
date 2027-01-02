import {
  MAX_COMMENTS,
  issueNumber,
  json,
  linkedOrNull,
  need,
  needSomeChange,
  out,
  sinceDay,
  withLogs,
} from "#lib/server/nodes/git/common.ts";
import type { CiRun, GitProvider, GitRequest, GitRun, LinkedRequest, Send } from "#lib/server/nodes/git/types.ts";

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

/** How much of an issue's history is read: the oldest events come first, and a new pull request is among the last. */
const TIMELINE_PAGE = 100;
const MAX_TIMELINE_PAGES = 10;

/** The pull requests that mention an issue, from any repository the token can see. */
async function linkedPulls(
  issuePath: string,
  send: Send,
): Promise<LinkedRequest[]> {
  const linked = new Map<unknown, LinkedRequest>();
  for (let page = 1; page <= MAX_TIMELINE_PAGES; page++) {
    const events = json(
      await send({
        method: "GET",
        path: `${issuePath}/timeline?per_page=${TIMELINE_PAGE}&page=${page}`,
      }),
    ) as unknown as {
      event: string;
      source?: { issue?: Record<string, unknown> };
    }[];

    for (const { event, source } of events) {
      const pull = source?.issue?.pull_request as { merged_at?: string | null } | undefined;
      if (
        event !== "cross-referenced" ||
        !source?.issue ||
        !pull
      ) {
        continue;
      }

      const { number, title, html_url: url, state, draft } = source.issue;
      const ended = pull.merged_at ? "merged" : "closed";

      linked.set(url, {
        number,
        title,
        url,
        state: state === "open" ? "open" : ended,
        draft: Boolean(draft),
      });
    }

    if (events.length < TIMELINE_PAGE) {
      break;
    }
  }

  return [...linked.values()];
}

/** The pull requests merged after a day, newest first, at most as many as one request gives. */
async function listMerged(
  request: GitRequest,
  send: Send,
): Promise<string> {
  const query = [`repo:${request.repo.trim()}`, "is:pr", "is:merged", `merged:>${sinceDay(request.since)}`]
    .map(encodeURIComponent)
    .join("+");
  const { items } = json(
    await send({
      method: "GET",
      path: `/search/issues?q=${query}&per_page=100`,
    }),
  ) as unknown as { items: Record<string, unknown>[] };

  return out(
    items.map((pull) => ({
      number: pull.number,
      title: pull.title,
      url: pull.html_url,
      author: (pull.user as { login?: string } | null)?.login,
      labels: ((pull.labels as { name: string }[]) ?? []).map((label) => label.name),
      body: pull.body ?? "",
    })),
  );
}

/** A workflow run with its failed jobs. */
async function getRun(
  request: GitRequest,
  repo: string,
  send: Send,
): Promise<string> {
  const path = `${repo}/actions/runs/${issueNumber(request.number)}`;
  const data = json(
    await send({
      method: "GET",
      path,
    }),
  );
  const { jobs } = json(
    await send({
      method: "GET",
      path: `${path}/jobs?filter=latest&per_page=100`,
    }),
  ) as unknown as {
    jobs: {
      id: number;
      name: string;
      conclusion: string;
      steps?: {
        name: string;
        conclusion: string;
      }[];
    }[];
  };
  const own = data.repository as {
    full_name: string;
    html_url: string;
  };
  const head = data.head_repository as { full_name: string } | null;
  const failed = jobs.filter((job) => job.conclusion === "failure");
  const run: CiRun = {
    number: data.id,
    url: data.html_url,
    status: String(data.conclusion ?? data.status),
    branch: String(data.head_branch ?? ""),
    repository: own.html_url,
    fork: head?.full_name === own.full_name ? "" : (head?.full_name ?? "a deleted repository"),
    failed: await withLogs(
      failed.map(({ name, steps = [] }) => ({
        name,
        steps: steps.filter((step) => step.conclusion === "failure").map((step) => step.name),
      })),
      (index) =>
        send({
          method: "GET",
          path: `${repo}/actions/jobs/${failed[index].id}/logs`,
          onlyEnd: true,
        }),
    ),
  };

  return out(run);
}

async function createRelease(
  request: GitRequest,
  repo: string,
  send: Send,
): Promise<string> {
  const tag = need(request.ref, "the release's tag");
  const data = json(
    await send({
      method: "POST",
      path: `${repo}/releases`,
      body: { tag_name: tag, name: request.title.trim() || tag, body: request.body, draft: request.draft },
    }),
  );

  return out({
    tag,
    url: data.html_url,
    draft: request.draft,
  });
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
        pullRequests: await linkedOrNull(() => linkedPulls(path, send)),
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
    case "list-merged":
      return listMerged(request, send);
    case "get-run":
      return getRun(request, repo, send);
    case "create-release":
      return createRelease(request, repo, send);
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
