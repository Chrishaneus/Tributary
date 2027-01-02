import {
  MAX_COMMENTS,
  issueNumber,
  linkedOrNull,
  need,
  needSomeChange,
  out,
  sendForJson,
  sinceDay,
  withLogs,
} from "#lib/server/nodes/git/common.ts";
import type {
  CiRun,
  GitProvider,
  GitRequest,
  GitRun,
  LinkedRequest,
  Send,
  GithubComment,
  GithubIssue,
  GithubJob,
  GithubMerged,
  GithubPullRequest,
  GithubTimelineEvent,
  GithubWorkflowRun,
} from "#lib/server/nodes/git/types.ts";

const labelsOf = ({ labels }: GithubIssue) => (labels ?? []).map((label) => label.name);

/** A pull request in the node's output. */
function pullRequest(data: GithubPullRequest) {
  return {
    number: data.number,
    title: data.title,
    url: data.html_url,
    state: data.state,
    draft: data.draft,
    sourceBranch: data.head?.ref,
    targetBranch: data.base?.ref,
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
    const events = await sendForJson<GithubTimelineEvent[]>(send, {
      method: "GET",
      path: `${issuePath}/timeline?per_page=${TIMELINE_PAGE}&page=${page}`,
    });

    for (const { event, source } of events) {
      const pull = source?.issue?.pull_request;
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
  const { items } = await sendForJson<{ items: GithubIssue[] }>(send, {
    method: "GET",
    path: `/search/issues?q=${query}&per_page=100`,
  });

  return out(
    items.map((pull) => ({
      number: pull.number,
      title: pull.title,
      url: pull.html_url,
      author: pull.user?.login,
      labels: labelsOf(pull),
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
  const data = await sendForJson<GithubWorkflowRun>(send, {
    method: "GET",
    path,
  });
  const { jobs } = await sendForJson<{ jobs: GithubJob[] }>(send, {
    method: "GET",
    path: `${path}/jobs?filter=latest&per_page=100`,
  });
  const { repository: own, head_repository: head } = data;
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
  const data = await sendForJson<Pick<GithubIssue, "html_url">>(send, {
    method: "POST",
    path: `${repo}/releases`,
    body: { tag_name: tag, name: request.title.trim() || tag, body: request.body, draft: request.draft },
  });

  return out({
    tag,
    url: data.html_url,
    draft: request.draft,
  });
}

async function getFile(
  request: GitRequest,
  repo: string,
  send: Send,
): Promise<string> {
  const path = need(request.path, "the file path").split("/").map(encodeURIComponent).join("/");
  const ref = request.ref.trim() ? `?ref=${encodeURIComponent(request.ref.trim())}` : "";

  // The file text, as it is.
  return send({
    method: "GET",
    path: `${repo}/contents/${path}${ref}`,
    accept: "application/vnd.github.raw+json",
  });
}

async function listIssues(
  repo: string,
  send: Send,
): Promise<string> {
  const issues = await sendForJson<GithubIssue[]>(send, {
    method: "GET",
    path: `${repo}/issues?state=open&per_page=30`,
  });
  return out(
    issues.map((issue) => ({
      number: issue.number,
      title: issue.title,
      url: issue.html_url,
      author: issue.user?.login,
      labels: labelsOf(issue),
      pullRequest: Boolean(issue.pull_request),
    })),
  );
}

/** An issue with its comments, and the pull requests that mention it. */
async function getIssue(
  request: GitRequest,
  repo: string,
  send: Send,
): Promise<string> {
  const path = `${repo}/issues/${issueNumber(request.number)}`;
  const data = await sendForJson<GithubIssue>(send, {
    method: "GET",
    path,
  });
  const comments = await sendForJson<GithubComment[]>(send, {
    method: "GET",
    path: `${path}/comments?per_page=${MAX_COMMENTS}`,
  });

  return out({
    number: data.number,
    title: data.title,
    body: data.body,
    author: data.user?.login,
    url: data.html_url,
    state: data.state,
    labels: labelsOf(data),
    comments: comments.map((comment) => ({ author: comment.user?.login, body: comment.body })),
    pullRequests: await linkedOrNull(() => linkedPulls(path, send)),
  });
}

async function getPullRequest(
  request: GitRequest,
  repo: string,
  send: Send,
): Promise<string> {
  const number = issueNumber(request.number);
  const data = await sendForJson<GithubPullRequest>(send, {
    method: "GET",
    path: `${repo}/pulls/${number}`,
  });
  const diff = await send({
    method: "GET",
    path: `${repo}/pulls/${number}`,
    accept: "application/vnd.github.diff",
  });

  return out({
    number: data.number,
    title: data.title,
    body: data.body,
    author: data.user?.login,
    url: data.html_url,
    state: data.state,
    diff,
  });
}

async function createIssue(
  request: GitRequest,
  repo: string,
  send: Send,
): Promise<string> {
  const body = { title: need(request.title, "a title"), body: request.body };
  const data = await sendForJson<GithubIssue>(send, {
    method: "POST",
    path: `${repo}/issues`,
    body,
  });

  return out({
    number: data.number,
    url: data.html_url,
  });
}

/** A pull request is an issue too, so both comment through the issue's comments. */
async function comment(
  request: GitRequest,
  repo: string,
  send: Send,
): Promise<string> {
  const body = { body: need(request.body, "the comment") };
  const data = await sendForJson<GithubComment>(send, {
    method: "POST",
    path: `${repo}/issues/${issueNumber(request.number)}/comments`,
    body,
  });

  return out({ url: data.html_url });
}

async function merge(
  request: GitRequest,
  repo: string,
  send: Send,
): Promise<string> {
  const number = issueNumber(request.number);
  const body = {
    merge_method: request.mergeMethod,
    ...(request.title.trim() ? { commit_title: request.title.trim() } : {}),
  };
  const data = await sendForJson<GithubMerged>(send, {
    method: "PUT",
    path: `${repo}/pulls/${number}/merge`,
    body,
  });

  return out({
    number: Number(number),
    merged: data.merged,
    sha: data.sha,
    message: data.message,
  });
}

/** GitHub needs the target branch, so the default one is looked up when none is given. */
async function defaultBranch(
  repo: string,
  send: Send,
): Promise<string> {
  const data = await sendForJson<{ default_branch?: string }>(send, {
    method: "GET",
    path: repo,
  });

  return data.default_branch ?? "";
}

async function createPullRequest(
  request: GitRequest,
  repo: string,
  send: Send,
): Promise<string> {
  const head = need(request.sourceBranch, "the branch with the changes");
  const title = need(request.title, "a title");

  const base = request.targetBranch.trim() || (await defaultBranch(repo, send));
  const body = { title, head, base, body: request.body, draft: request.draft };

  const data = await sendForJson<GithubPullRequest>(send, {
    method: "POST",
    path: `${repo}/pulls`,
    body,
  });

  return out(pullRequest(data));
}

async function updatePullRequest(
  request: GitRequest,
  repo: string,
  send: Send,
): Promise<string> {
  const number = issueNumber(request.number);

  needSomeChange(request);

  // Only what was filled in changes.
  const body = {
    ...(request.title.trim() ? { title: request.title.trim() } : {}),
    ...(request.body.trim() ? { body: request.body } : {}),
    ...(request.targetBranch.trim() ? { base: request.targetBranch.trim() } : {}),
    ...(request.state ? { state: request.state === "close" ? "closed" : "open" } : {}),
  };

  const data = await sendForJson<GithubPullRequest>(send, {
    method: "PATCH",
    path: `${repo}/pulls/${number}`,
    body,
  });

  return out(pullRequest(data));
}

async function run({
  request,
  send,
}: GitRun): Promise<string> {
  const repo = `/repos/${need(request.repo, "the repository as owner/name")}`;
  switch (request.action) {
    case "get-file":
      return getFile(request, repo, send);
    case "list-issues":
      return listIssues(repo, send);
    case "get-issue":
      return getIssue(request, repo, send);
    case "get-pr":
      return getPullRequest(request, repo, send);
    case "create-issue":
      return createIssue(request, repo, send);
    case "comment":
    case "comment-pr":
      return comment(request, repo, send);
    case "merge-pr":
      return merge(request, repo, send);
    case "create-pr":
      return createPullRequest(request, repo, send);
    case "update-pr":
      return updatePullRequest(request, repo, send);
    case "list-merged":
      return listMerged(request, send);
    case "get-run":
      return getRun(request, repo, send);
    case "create-release":
      return createRelease(request, repo, send);
  }
}

export const github: GitProvider = {
  name: "GitHub",
  defaultBaseUrl: "https://api.github.com",
  accept: "application/vnd.github+json",
  authHeaders: (token) => ({ Authorization: `Bearer ${token}` }),
  run,
};
