// The Git servers that may be found from an address. A token only ever goes to github.com, gitlab.com and the
// servers named in GIT_SERVERS, so an address in a run's input can't send one somewhere else.
import type { GitProviderName } from "#lib/common/types";
import type { GitServer } from "#lib/server/nodes/git/types.ts";

const TOKENS: Record<GitProviderName, string> = {
  github: "GITHUB_TOKEN",
  gitlab: "GITLAB_TOKEN",
  phabricator: "PHABRICATOR_TOKEN",
};

/** Where a server of each kind has its API, below its own address. */
const API_PATHS: Record<GitProviderName, string> = {
  github: "/api/v3",
  gitlab: "/api/v4",
  phabricator: "",
};

const PUBLIC_SERVERS: GitServer[] = [
  { host: "github.com", provider: "github", tokenSecret: TOKENS.github, api: "https://api.github.com" },
  { host: "gitlab.com", provider: "gitlab", tokenSecret: TOKENS.gitlab, api: "https://gitlab.com/api/v4" },
];

const isProvider = (name: string): name is GitProviderName => Object.hasOwn(TOKENS, name);

/** Reads one entry of GIT_SERVERS: an address, its provider, and optionally a token secret and the API's address. */
function readServer(entry: string): GitServer {
  const [address, provider = "", ...rest] = entry.split(/\s+/);
  const withScheme = /^https?:\/\//i.test(address) ? address : `https://${address}`;
  if (!isProvider(provider) || !URL.canParse(withScheme)) {
    throw new Error(
      `A Git server isn't written right: "${entry}". Write an address and github, gitlab or phabricator, such as "git.example.com gitlab".`,
    );
  }

  const { origin, host } = new URL(withScheme);
  const api = rest.find((part) => /^https?:\/\//i.test(part));
  const tokenSecret = rest.find((part) => part !== api);

  return {
    host,
    provider,
    tokenSecret: tokenSecret?.replace(/^SECRET_/, "") ?? TOKENS[provider],
    api: api?.replace(/\/+$/, "") ?? origin + API_PATHS[provider],
  };
}

/** Reads a list of servers, separated by ";". Throws for an entry that isn't right. */
export const readGitServers = (text: string): GitServer[] =>
  text
    .split(";")
    .map((entry) => entry.trim())
    .filter(Boolean)
    .map(readServer);

/** The servers in GIT_SERVERS, which is set under Settings › Git servers or in .env, then the public ones. */
export const gitServers = (): GitServer[] => [...readGitServers(process.env.GIT_SERVERS ?? ""), ...PUBLIC_SERVERS];
