import { MAX_COMMENTS, issueNumber, json, need, needSomeChange, out } from "#lib/server/nodes/git/common.ts";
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
async function waitUntilChecked(
  path: string,
  send: Send,
): Promise<void> {
  for (let tries = 0; tries < PREPARE_TRIES; tries++) {
    const status = json(
      await send({
        method: "GET",
        path,
      }),
    );
    if (!STILL_CHECKING.has(String(status.detailed_merge_status ?? status.merge_status))) {
      break;
    }

    await new Promise((resolve) => setTimeout(resolve, PREPARE_WAIT_MS));
  }
}

async function getFile(
  request: GitRequest,
  project: string,
  send: Send,
): Promise<string> {
  const path = encodeURIComponent(need(request.path, "the file path"));
  const ref = encodeURIComponent(request.ref.trim() || "HEAD");

  return send({
    method: "GET",
    path: `${project}/repository/files/${path}/raw?ref=${ref}`,
  });
}

async function listIssues(
  project: string,
  send: Send,
): Promise<string> {
  const issues = json(
    await send({
      method: "GET",
      path: `${project}/issues?state=opened&per_page=30`,
    }),
  );
  return out(
    (issues as unknown as Record<string, unknown>[]).map((issue) => ({
      number: issue.iid,
      title: issue.title,
      url: issue.web_url,
      author: (issue.author as { username?: string } | null)?.username,
      labels: issue.labels,
    })),
  );
}

async function getIssue(
  request: GitRequest,
  project: string,
  send: Send,
): Promise<string> {
  const path = `${project}/issues/${issueNumber(request.number)}`;
  const data = json(
    await send({
      method: "GET",
      path,
    }),
  );
  const notes = json(
    await send({
      method: "GET",
      path: `${path}/notes?sort=asc&per_page=${MAX_COMMENTS}`,
    }),
  ) as unknown as Record<string, unknown>[];
  const author = (from: Record<string, unknown>) => (from.author as { username?: string } | null)?.username;

  return out({
    number: data.iid,
    title: data.title,
    body: data.description,
    author: author(data),
    url: data.web_url,
    state: data.state,
    labels: data.labels,
    // GitLab also notes what happened to the issue, such as a changed label.
    comments: notes.filter((note) => !note.system).map((note) => ({ author: author(note), body: note.body })),
  });
}

async function getMergeRequest(
  request: GitRequest,
  project: string,
  send: Send,
): Promise<string> {
  const path = `${project}/merge_requests/${issueNumber(request.number)}/changes`;
  let data = json(
    await send({
      method: "GET",
      path,
    }),
  );
  // GitLab works out a new merge request's diff in the background, and until it has (prepared_at
  // is set) the changes come back empty. Wait for it a little.
  for (let tries = 0; data.prepared_at === null && tries < PREPARE_TRIES; tries++) {
    await new Promise((resolve) => setTimeout(resolve, PREPARE_WAIT_MS));
    data = json(
      await send({
        method: "GET",
        path,
      }),
    );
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
      .map((change) => `--- ${change.new_path}\n${change.diff}`)
      .join("\n"),
  });
}

async function createIssue(
  request: GitRequest,
  project: string,
  send: Send,
): Promise<string> {
  const body = { title: need(request.title, "a title"), description: request.body };
  const data = json(
    await send({
      method: "POST",
      path: `${project}/issues`,
      body,
    }),
  );

  return out({
    number: data.iid,
    url: data.web_url,
  });
}

async function commentOnIssue(
  request: GitRequest,
  project: string,
  send: Send,
): Promise<string> {
  const body = { body: need(request.body, "the comment") };
  const data = json(
    await send({
      method: "POST",
      path: `${project}/issues/${issueNumber(request.number)}/notes`,
      body,
    }),
  );

  return out({ id: data.id });
}

async function commentOnMergeRequest(
  request: GitRequest,
  project: string,
  send: Send,
): Promise<string> {
  // Merge requests have their own notes, apart from the issues'.
  const path = `${project}/merge_requests/${issueNumber(request.number)}/notes`;
  const data = json(
    await send({
      method: "POST",
      path,
      body: { body: need(request.body, "the comment") },
    }),
  );

  return out({ id: data.id });
}

async function merge(
  request: GitRequest,
  project: string,
  send: Send,
): Promise<string> {
  const number = issueNumber(request.number);

  // How GitLab merges (merge commit, semi-linear or fast-forward) is a project setting.
  if (request.mergeMethod === "rebase") {
    throw new Error(
      "GitLab can't rebase while merging; the project's merge method decides that. Pick merge or squash.",
    );
  }

  const path = `${project}/merge_requests/${number}`;

  await waitUntilChecked(path, send);

  const squash = request.mergeMethod === "squash";
  const message = request.title.trim();
  const body = {
    squash,
    ...(message ? { [squash ? "squash_commit_message" : "merge_commit_message"]: message } : {}),
  };
  const data = json(
    await send({
      method: "PUT",
      path: `${path}/merge`,
      body,
    }),
  );

  return out({
    ...mergeRequest(data),
    merged: data.state === "merged",
    sha: data.merge_commit_sha ?? data.squash_commit_sha ?? data.sha,
  });
}

async function createMergeRequest(
  request: GitRequest,
  project: string,
  send: Send,
): Promise<string> {
  const source = need(request.sourceBranch, "the branch with the changes");
  const title = need(request.title, "a title");
  const target =
    request.targetBranch.trim() ||
    String(
      json(
        await send({
          method: "GET",
          path: project,
        }),
      ).default_branch ?? "",
    );
  const body = {
    source_branch: source,
    target_branch: target,
    // GitLab treats a merge request whose title starts with "Draft:" as a draft.
    title: request.draft && !/^draft:/i.test(title) ? `Draft: ${title}` : title,
    description: request.body,
  };

  return out(
    mergeRequest(
      json(
        await send({
          method: "POST",
          path: `${project}/merge_requests`,
          body,
        }),
      ),
    ),
  );
}

async function updateMergeRequest(
  request: GitRequest,
  project: string,
  send: Send,
): Promise<string> {
  const number = issueNumber(request.number);

  needSomeChange(request);

  const body = {
    ...(request.title.trim() ? { title: request.title.trim() } : {}),
    ...(request.body.trim() ? { description: request.body } : {}),
    ...(request.targetBranch.trim() ? { target_branch: request.targetBranch.trim() } : {}),
    ...(request.state ? { state_event: request.state } : {}),
  };

  return out(
    mergeRequest(
      json(
        await send({
          method: "PUT",
          path: `${project}/merge_requests/${number}`,
          body,
        }),
      ),
    ),
  );
}

async function run({
  request,
  send,
}: GitRun): Promise<string> {
  const project = `/projects/${encodeURIComponent(need(request.repo, "the project as group/name"))}`;
  switch (request.action) {
    case "get-file":
      return getFile(request, project, send);
    case "list-issues":
      return listIssues(project, send);
    case "get-issue":
      return getIssue(request, project, send);
    case "get-pr":
      return getMergeRequest(request, project, send);
    case "create-issue":
      return createIssue(request, project, send);
    case "comment":
      return commentOnIssue(request, project, send);
    case "comment-pr":
      return commentOnMergeRequest(request, project, send);
    case "merge-pr":
      return merge(request, project, send);
    case "create-pr":
      return createMergeRequest(request, project, send);
    case "update-pr":
      return updateMergeRequest(request, project, send);
  }
}

export const gitlab: GitProvider = {
  name: "GitLab",
  defaultBaseUrl: "https://gitlab.com/api/v4",
  accept: "application/json",
  authHeaders: (token) => ({ "PRIVATE-TOKEN": token }),
  run,
};
