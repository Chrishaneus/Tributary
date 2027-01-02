import type { TextResult } from "#lib/server/engine/types.ts";
import {
  hideValue,
  readText,
  readTextEnd,
} from "#lib/server/http/http-reply.ts";
import { resolveRequest } from "#lib/server/nodes/git/address.ts";
import { WRITES } from "#lib/server/nodes/git/common.ts";
import { github } from "#lib/server/nodes/git/github.ts";
import { gitlab } from "#lib/server/nodes/git/gitlab.ts";
import { phabricator } from "#lib/server/nodes/git/phabricator.ts";
import type {
  Call,
  GitProvider,
  GitRequest,
  ResolvedGitRequest,
} from "#lib/server/nodes/git/types.ts";
import {
  guardedFetch,
  type NetworkPolicy,
  requireSecret,
} from "#lib/server/security";

export { serverOf } from "#lib/server/nodes/git/address.ts";
export { readGitServers } from "#lib/server/nodes/git/servers.ts";
export type { GitRequest } from "#lib/server/nodes/git/types.ts";

const PROVIDERS: Record<ResolvedGitRequest["provider"], GitProvider> = { github, gitlab, phabricator };

/**
 * The token, if one is set. Reading works without one on GitHub and GitLab (public repositories);
 * writing doesn't, and Phabricator always needs one.
 */
function readToken(request: GitRequest): string {
  const name = request.tokenSecret.trim();
  const required = WRITES.has(request.action) || request.provider === "phabricator";
  if (!name) {
    if (required) {
      throw new Error("Enter the token secret: this action needs a token.");
    }

    return "";
  }

  try {
    return requireSecret(name, "token");
  } catch (error) {
    if (required) {
      throw error;
    }

    return "";
  }
}

/** The API base URL, without a trailing slash. Phabricator's is its server's address. */
function apiBase(
  request: GitRequest,
  provider: GitProvider,
): string {
  const base = (request.baseUrl.trim() || provider.defaultBaseUrl).replace(/\/+$/, "");
  if (!base) {
    throw new Error(`Enter the ${provider.name} server's address, such as https://phabricator.example.com.`);
  }

  // People often paste Phabricator's API address; calls add /api/ themselves.
  return request.provider === "phabricator" ? base.replace(/\/api$/, "") : base;
}

/** What to check after a failed call, as a sentence to add to its error, or nothing. */
function failureHint(
  status: number,
  action: GitRequest["action"],
): string {
  if (status === 401 || status === 403) {
    return " Check the token and its permissions.";
  }

  if (status === 404) {
    return " Check the repository, path or number (private repositories need a token).";
  }

  if (
    [405, 406, 409].includes(status) ||
    (status === 422 && action === "merge-pr")
  ) {
    return " It can't be merged as it is: it may be closed, a draft, have conflicts, or wait on checks or approvals.";
  }

  if (action === "create-release" && [400, 403, 409, 422].includes(status)) {
    return " On GitLab, the tag must exist already, and not have a release yet.";
  }

  if (status === 422) {
    return " Check the branches: they must exist, differ, and not already have an open request.";
  }

  return "";
}

/** Runs a Git node: calls the GitHub, GitLab or Phabricator API and returns compact results. */
export async function runGit(
  given: GitRequest,
  signal: AbortSignal,
  policy: NetworkPolicy,
): Promise<TextResult> {
  const request = resolveRequest(given);
  const provider = PROVIDERS[request.provider];
  const base = apiBase(request, provider);
  const token = readToken(request);

  const send = async (call: Call): Promise<string> => {
    const headers: Record<string, string> = {
      Accept: call.accept ?? provider.accept,
      "User-Agent": "ai-workflow-automation",
      ...(token && provider.authHeaders ? provider.authHeaders(token) : {}),
    };

    let body: string | undefined;
    if (call.form) {
      headers["Content-Type"] = "application/x-www-form-urlencoded";
      body = call.form.toString();
    } else if (call.body !== undefined) {
      headers["Content-Type"] = "application/json";
      body = JSON.stringify(call.body);
    }

    const response = await guardedFetch(
      base + call.path,
      {
        method: call.method,
        headers,
        body,
        signal,
      },
      policy,
    );
    const text = await (call.onlyEnd ? readTextEnd(response) : readText(response));
    if (!response.ok) {
      const hint = failureHint(response.status, request.action);
      throw new Error(`${provider.name} answered ${response.status}.${hint} ${hideValue(text, token).slice(0, 200)}`);
    }

    return text;
  };

  const text = await provider.run({
    request,
    send,
    token,
    base,
  });

  return { text, meta: { provider: request.provider, action: request.action } };
}
