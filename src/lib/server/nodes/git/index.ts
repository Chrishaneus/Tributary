import { github } from "#lib/server/nodes/git/github.ts";
import { gitlab } from "#lib/server/nodes/git/gitlab.ts";
import type { GitProvider, GitRequest } from "#lib/server/nodes/git/common.ts";
import { guardedFetch, type NetPolicy } from "#lib/server/security/network-guard.ts";
import { fillSecrets } from "#lib/server/security/secrets.ts";

export type { GitRequest } from "#lib/server/nodes/git/common.ts";

const PROVIDERS: Record<GitRequest["provider"], GitProvider> = { github, gitlab };

const WRITES = new Set<GitRequest["action"]>(["create-issue", "comment"]);

/** The token, if one is set. Reading works without one (public repositories); writing doesn't. */
function readToken(r: GitRequest): string {
  const name = r.tokenSecret.trim();
  if (!name) return "";
  try {
    return fillSecrets(`{{secret.${name}}}`);
  } catch (err) {
    if (WRITES.has(r.action)) throw err;
    return "";
  }
}

/** Runs a Git node: calls the GitHub or GitLab API and returns compact results. */
export async function runGit(
  r: GitRequest,
  signal: AbortSignal,
  policy: NetPolicy,
): Promise<{ text: string; meta: Record<string, unknown> }> {
  const provider = PROVIDERS[r.provider];
  const base = (r.baseUrl.trim() || provider.defaultBaseUrl).replace(/\/+$/, "");
  const token = readToken(r);

  const replies: string[] = [];
  for (const call of provider.calls(r)) {
    const headers: Record<string, string> = {
      Accept: call.accept ?? provider.accept,
      "User-Agent": "ai-workflow-automation",
      ...(token ? provider.authHeaders(token) : {}),
    };
    if (call.body !== undefined) headers["Content-Type"] = "application/json";
    const res = await guardedFetch(
      base + call.path,
      { method: call.method, headers, body: call.body === undefined ? undefined : JSON.stringify(call.body), signal },
      policy,
    );
    const text = await res.text();
    if (!res.ok) {
      const hint =
        res.status === 401 || res.status === 403
          ? " Check the token and its permissions."
          : res.status === 404
            ? " Check the repository, path or number (private repositories need a token)."
            : "";
      throw new Error(`${provider.name} answered ${res.status}.${hint} ${text.slice(0, 200)}`);
    }
    replies.push(text);
  }
  return { text: provider.shape(r, replies), meta: { provider: r.provider, action: r.action } };
}
