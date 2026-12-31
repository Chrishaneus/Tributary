import { hideValue } from "#lib/server/http-reply.ts";
import type { TextResult } from "#lib/server/engine/types.ts";
import { github } from "#lib/server/nodes/git/github.ts";
import { gitlab } from "#lib/server/nodes/git/gitlab.ts";
import { phabricator } from "#lib/server/nodes/git/phabricator.ts";
import { WRITES } from "#lib/server/nodes/git/common.ts";
import type { Call, GitProvider, GitRequest } from "#lib/server/nodes/git/types.ts";
import { guardedFetch, type NetPolicy } from "#lib/server/security/network-guard.ts";
import { requireSecret } from "#lib/server/security/secrets.ts";

export type { GitRequest } from "#lib/server/nodes/git/types.ts";

const PROVIDERS: Record<GitRequest["provider"], GitProvider> = { github, gitlab, phabricator };

/**
 * The token, if one is set. Reading works without one on GitHub and GitLab (public repositories);
 * writing doesn't, and Phabricator always needs one.
 */
function readToken(r: GitRequest): string {
  const name = r.tokenSecret.trim();
  const required = WRITES.has(r.action) || r.provider === "phabricator";
  if (!name) {
    if (required) throw new Error("Enter the token secret: this action needs a token.");
    return "";
  }

  try {
    return requireSecret(name, "token");
  } catch (err) {
    if (required) throw err;
    return "";
  }
}

/** The API base URL, without a trailing slash. Phabricator's is its server's address. */
function apiBase(r: GitRequest, provider: GitProvider): string {
  const base = (r.baseUrl.trim() || provider.defaultBaseUrl).replace(/\/+$/, "");
  if (!base) throw new Error(`Enter the ${provider.name} server's address, such as https://phabricator.example.com.`);
  // People often paste Phabricator's API address; calls add /api/ themselves.
  return r.provider === "phabricator" ? base.replace(/\/api$/, "") : base;
}

/** What to check after a failed call, as a sentence to add to its error, or nothing. */
function failureHint(status: number, action: GitRequest["action"]): string {
  if (status === 401 || status === 403) return " Check the token and its permissions.";
  if (status === 404) return " Check the repository, path or number (private repositories need a token).";

  if ([405, 406, 409].includes(status) || (status === 422 && action === "merge-pr")) {
    return " It can't be merged as it is: it may be closed, a draft, have conflicts, or wait on checks or approvals.";
  }

  if (status === 422) return " Check the branches: they must exist, differ, and not already have an open request.";

  return "";
}

/** Runs a Git node: calls the GitHub, GitLab or Phabricator API and returns compact results. */
export async function runGit(r: GitRequest, signal: AbortSignal, policy: NetPolicy): Promise<TextResult> {
  const provider = PROVIDERS[r.provider];
  const base = apiBase(r, provider);
  const token = readToken(r);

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

    const response = await guardedFetch(base + call.path, { method: call.method, headers, body, signal }, policy);
    const text = await response.text();
    if (!response.ok) {
      const hint = failureHint(response.status, r.action);
      throw new Error(`${provider.name} answered ${response.status}.${hint} ${hideValue(text, token).slice(0, 200)}`);
    }

    return text;
  };

  const text = await provider.run({ request: r, send, token, base });
  return { text, meta: { provider: r.provider, action: r.action } };
}
