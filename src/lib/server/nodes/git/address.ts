// Finds the server, repository and number that an address is about, for Git nodes that go by the address.
import type { GitProviderName } from "#lib/common/types";
import { gitServers } from "#lib/server/nodes/git/servers.ts";
import type {
  GitPlace,
  GitRequest,
  GitTarget,
  GitServer,
  ResolvedGitRequest,
} from "#lib/server/nodes/git/types.ts";

const SEGMENT = /^(?!\.{1,2}$)[\w.~+-]+$/;

/** Splits an address into host and path: https://host/path, ssh://user@host/path or user@host:path. */
function splitAddress(address: string): {
  host: string;
  path: string;
  isSsh: boolean;
} | null {
  const [, sshHost, sshPath] = /^[^@/\s]+@([\w.-]+):(.+)$/.exec(address) ?? [];
  if (sshHost) {
    return { host: sshHost.toLowerCase(), path: sshPath, isSsh: true };
  }

  if (!/^(?:https?|ssh|git):\/\//i.test(address) || !URL.canParse(address)) {
    return null;
  }

  const url = new URL(address);
  const isSsh = !url.protocol.startsWith("http");

  // SSH has a port of its own, which says nothing about the web server.
  return { host: isSsh ? url.hostname.toLowerCase() : url.host, path: url.pathname, isSsh };
}

const serverAt = (
  host: string,
  isSsh: boolean,
): GitServer | undefined =>
  gitServers().find((server) => server.host === host || (isSsh && server.host.replace(/:\d+$/, "") === host));

const KINDS: Record<string, GitPlace["kind"]> = {
  issues: "issue",
  work_items: "issue",
  pull: "request",
  merge_requests: "request",
  runs: "run",
  pipelines: "run",
  jobs: "job",
};

/** What a path's end is about, such as ["pull", "42"]. */
function numbered(parts: string[]): Pick<GitPlace, "kind" | "number"> {
  const [name, number = ""] = parts[0] === "actions" ? parts.slice(1) : parts;
  const kind = KINDS[name];

  return kind && /^\d+$/.test(number) ? { kind, number } : { number: "" };
}

function onGithub(parts: string[]): GitTarget {
  return { repo: parts.slice(0, 2).join("/"), ...numbered(parts.slice(2)) };
}

/** A project can be inside several groups; "-" comes before the pages about it, but not in old addresses. */
function onGitlab(parts: string[]): GitTarget {
  const dash = parts.indexOf("-");
  const old = parts.findIndex((part, index) => index >= 2 && part in KINDS && /^\d+$/.test(parts[index + 1] ?? ""));
  const end = [dash, old].find((index) => index !== -1) ?? parts.length;

  return { repo: parts.slice(0, end).join("/"), ...numbered(parts.slice(end === dash ? end + 1 : end)) };
}

/** /T12 and /D34, or a repository's page: /source/name/ or /diffusion/CALLSIGN/. */
function onPhabricator(parts: string[]): GitTarget {
  const [first = "", second = ""] = parts;
  const [object, letter] = /^([TD])\d+$/.exec(first) ?? [];
  if (object) {
    return { repo: "", kind: letter === "T" ? "issue" : "request", number: object };
  }

  return { repo: first === "source" || first === "diffusion" ? second : "", number: "" };
}

const READERS: Record<GitProviderName, (parts: string[]) => GitTarget> = {
  github: onGithub,
  gitlab: onGitlab,
  phabricator: onPhabricator,
};

/** The server an address belongs to, or nothing when it isn't a known one. */
export function serverOf(address: string): GitServer | undefined {
  const split = splitAddress(address.trim());
  return split ? serverAt(split.host, split.isSsh) : undefined;
}

/** Reads an address. Without a server in it, such as "owner/name", it's on the first known one. */
export function placeOf(text: string): GitPlace {
  const address = text.trim();
  const split = splitAddress(address);
  const server = split ? serverAt(split.host, split.isSsh) : gitServers()[0];
  if (!server) {
    throw new Error(
      `${split!.host} isn't a Git server this app knows. Add it under Settings › Git servers, with github, gitlab or phabricator after it, such as "${split!.host} gitlab".`,
    );
  }

  const parts = (split?.path ?? address).split(/[?#]/)[0].split("/").filter(Boolean);
  const isRepository = server.provider === "phabricator" || parts.length >= 2;
  if (!isRepository || !parts.every((part) => SEGMENT.test(part))) {
    throw new Error(`"${address}" isn't an address of something on a Git server, or a repository as owner/name.`);
  }

  const { repo, ...about } = READERS[server.provider](parts);

  return { server, repo: repo.replace(/\.git$/, ""), ...about };
}

const COMMENTS = new Set<GitRequest["action"]>(["comment", "comment-pr"]);

/** What an action's address may be about; the others only need the repository. */
const WANTED: Partial<Record<GitRequest["action"], GitPlace["kind"][]>> = {
  "get-issue": ["issue"],
  "get-pr": ["request"],
  "update-pr": ["request"],
  "merge-pr": ["request"],
  "get-run": ["run", "job"],
  comment: ["issue", "request"],
  "comment-pr": ["issue", "request"],
};

const NAMES: Record<NonNullable<GitPlace["kind"]>, string> = {
  issue: "an issue",
  request: "a pull request",
  run: "a CI run",
  job: "a CI job",
};

/** Comments go to what the address is about. Phabricator has one action for both. */
function actionFor(
  action: GitRequest["action"],
  {
    server,
    kind,
  }: GitPlace,
): GitRequest["action"] {
  if (!COMMENTS.has(action)) {
    return action;
  }

  if (server.provider === "phabricator" || kind === "issue") {
    return "comment";
  }

  return kind === "request" ? "comment-pr" : action;
}

/** Fills in the provider, server, token and number of a request that goes by the address in its `repo`. */
export function resolveRequest(request: GitRequest): ResolvedGitRequest {
  const { provider } = request;
  if (provider !== "auto") {
    return { ...request, provider };
  }

  if (!request.repo.trim()) {
    throw new Error("Enter the address of the repository, issue or pull request.");
  }

  const place = placeOf(request.repo);
  const { server, repo, kind, number } = place;
  const wanted = WANTED[request.action];
  // A number of its own is about the repository, whatever page the address was of.
  const ownNumber = request.number.trim();
  if (
    wanted &&
    !ownNumber &&
    !wanted.includes(kind)
  ) {
    const names = wanted.map((name) => NAMES[name!]).join(" or ");
    throw new Error(`"${request.repo.trim()}" isn't the address of ${names}.`);
  }

  return {
    ...request,
    provider: server.provider,
    action: actionFor(request.action, place),
    baseUrl: server.api,
    repo,
    number: ownNumber || number,
    isJob: !ownNumber && kind === "job",
    tokenSecret: server.tokenSecret,
  };
}
