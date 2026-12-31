import { issueNumber, json, need, needSomeChange, out } from "#lib/server/nodes/git/common.ts";
import type { GitProvider, GitRun, GitRequest, Send } from "#lib/server/nodes/git/types.ts";

/** A merge request in the node's output, with the same fields as a GitHub pull request. */
function mergeRequest(data: Record<string, unknown>) {
  return {
    number: data.iid,
    title: data.title,
    url: data.web_url,
    state: data.state,
    draft: data.draft ?? data.work_in_progress,
    sourceBranch: data.source_branch,
    targetBranch: data.target_branch,
  };
}

/** How often, and how far apart, get-pr asks again for a merge request whose diff isn't ready. */
const PREPARE_TRIES = 10;
const PREPARE_WAIT_MS = 1000;
/** Merge statuses that mean GitLab hasn't finished working out whether it can merge. */
const STILL_CHECKING = new Set(["unchecked", "checking", "cannot_be_merged_recheck", "preparing", "approvals_syncing"]);

/**
 * GitLab checks whether a merge request can be merged in the background, again whenever its target branch
 * moves, and refuses to merge until it knows. Waits for it a little.
 */
async function waitUntilChecked(path: string, send: Send): Promise<void> {
  for (let tries = 0; tries < PREPARE_TRIES; tries++) {
    const status = json(await send({ method: "GET", path }));
    if (!STILL_CHECKING.has(String(status.detailed_merge_status ?? status.merge_status))) break;
    await new Promise((resolve) => setTimeout(resolve, PREPARE_WAIT_MS));
  }
}

async function getFile(r: GitRequest, project: string, send: Send): Promise<string> {
  const path = encodeURIComponent(need(r.path, "the file path"));
  const ref = encodeURIComponent(r.ref.trim() || "HEAD");
  return send({ method: "GET", path: `${project}/repository/files/${path}/raw?ref=${ref}` });
}

async function listIssues(project: string, send: Send): Promise<string> {
  const issues = json(await send({ method: "GET", path: `${project}/issues?state=opened&per_page=30` }));
  return out(
    (issues as unknown as Record<string, unknown>[]).map((i) => ({
      number: i.iid,
      title: i.title,
      url: i.web_url,
      author: (i.author as { username?: string } | null)?.username,
      labels: i.labels,
    })),
  );
}

async function getMergeRequest(r: GitRequest, project: string, send: Send): Promise<string> {
  const path = `${project}/merge_requests/${issueNumber(r.number)}/changes`;
  let data = json(await send({ method: "GET", path }));
  // GitLab works out a new merge request's diff in the background, and until it has (prepared_at
  // is set) the changes come back empty. Wait for it a little.
  for (let tries = 0; data.prepared_at === null && tries < PREPARE_TRIES; tries++) {
    await new Promise((resolve) => setTimeout(resolve, PREPARE_WAIT_MS));
    data = json(await send({ method: "GET", path }));
  }

  return out({
    number: data.iid,
    title: data.title,
    body: data.description,
    author: (data.author as { username?: string } | null)?.username,
    url: data.web_url,
    state: data.state,
    diff: (
      (data.changes as {
        new_path: string;
        diff: string;
      }[]) ?? []
    )
      .map((c) => `--- ${c.new_path}\n${c.diff}`)
      .join("\n"),
  });
}

async function createIssue(r: GitRequest, project: string, send: Send): Promise<string> {
  const body = { title: need(r.title, "a title"), description: r.body };
  const data = json(await send({ method: "POST", path: `${project}/issues`, body }));
  return out({ number: data.iid, url: data.web_url });
}

async function commentOnIssue(r: GitRequest, project: string, send: Send): Promise<string> {
  const body = { body: need(r.body, "the comment") };
  const data = json(await send({ method: "POST", path: `${project}/issues/${issueNumber(r.number)}/notes`, body }));
  return out({ id: data.id });
}

async function commentOnMergeRequest(r: GitRequest, project: string, send: Send): Promise<string> {
  // Merge requests have their own notes, apart from the issues'.
  const path = `${project}/merge_requests/${issueNumber(r.number)}/notes`;
  const data = json(await send({ method: "POST", path, body: { body: need(r.body, "the comment") } }));
  return out({ id: data.id });
}

async function merge(r: GitRequest, project: string, send: Send): Promise<string> {
  const n = issueNumber(r.number);

  // How GitLab merges (merge commit, semi-linear or fast-forward) is a project setting.
  if (r.mergeMethod === "rebase") {
    throw new Error(
      "GitLab can't rebase while merging; the project's merge method decides that. Pick merge or squash.",
    );
  }

  const path = `${project}/merge_requests/${n}`;
  await waitUntilChecked(path, send);

  const squash = r.mergeMethod === "squash";
  const message = r.title.trim();
  const body = {
    squash,
    ...(message ? { [squash ? "squash_commit_message" : "merge_commit_message"]: message } : {}),
  };
  const data = json(await send({ method: "PUT", path: `${path}/merge`, body }));
  return out({
    ...mergeRequest(data),
    merged: data.state === "merged",
    sha: data.merge_commit_sha ?? data.squash_commit_sha ?? data.sha,
  });
}

async function createMergeRequest(r: GitRequest, project: string, send: Send): Promise<string> {
  const source = need(r.sourceBranch, "the branch with the changes");
  const title = need(r.title, "a title");
  const target =
    r.targetBranch.trim() || String(json(await send({ method: "GET", path: project })).default_branch ?? "");
  const body = {
    source_branch: source,
    target_branch: target,
    // GitLab treats a merge request whose title starts with "Draft:" as a draft.
    title: r.draft && !/^draft:/i.test(title) ? `Draft: ${title}` : title,
    description: r.body,
  };

  return out(mergeRequest(json(await send({ method: "POST", path: `${project}/merge_requests`, body }))));
}

async function updateMergeRequest(r: GitRequest, project: string, send: Send): Promise<string> {
  const n = issueNumber(r.number);
  needSomeChange(r);

  const body = {
    ...(r.title.trim() ? { title: r.title.trim() } : {}),
    ...(r.body.trim() ? { description: r.body } : {}),
    ...(r.targetBranch.trim() ? { target_branch: r.targetBranch.trim() } : {}),
    ...(r.state ? { state_event: r.state } : {}),
  };

  return out(mergeRequest(json(await send({ method: "PUT", path: `${project}/merge_requests/${n}`, body }))));
}

async function run({ request: r, send }: GitRun): Promise<string> {
  const project = `/projects/${encodeURIComponent(need(r.repo, "the project as group/name"))}`;
  switch (r.action) {
    case "get-file":
      return getFile(r, project, send);
    case "list-issues":
      return listIssues(project, send);
    case "get-pr":
      return getMergeRequest(r, project, send);
    case "create-issue":
      return createIssue(r, project, send);
    case "comment":
      return commentOnIssue(r, project, send);
    case "comment-pr":
      return commentOnMergeRequest(r, project, send);
    case "merge-pr":
      return merge(r, project, send);
    case "create-pr":
      return createMergeRequest(r, project, send);
    case "update-pr":
      return updateMergeRequest(r, project, send);
  }
}

export const gitlab: GitProvider = {
  name: "GitLab",
  defaultBaseUrl: "https://gitlab.com/api/v4",
  accept: "application/json",
  authHeaders: (token) => ({ "PRIVATE-TOKEN": token }),
  run,
};
