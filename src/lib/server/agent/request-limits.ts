import { SECRET_PREFIX } from "#lib/common/constants";
// What an Agent's HTTP and page tools may call, beyond the app's own network rules, for work such as testing a site's
// security. The limits come from the node's settings, never from the model.
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { linesOf, namesOf } from "#lib/common/lists.ts";
import type { AgentConfig } from "#lib/common/types";
import {
  BlockedUrlError,
  ensureEnvLoaded,
  type NetworkPolicy,
  requireSecret,
} from "#lib/server/security";

const MAX_DECODES = 3;

/** A path as a server may read it: decoded, without "..", "//", ";parameters" or capitals. */
function plainPath(pathname: string): string {
  let decoded = pathname;
  for (let round = 0; round < MAX_DECODES && decoded.includes("%"); round++) {
    try {
      decoded = decodeURIComponent(decoded);
    } catch {
      break;
    }
  }

  const withoutParameters = decoded.replaceAll("\\", "/").replace(/;[^/]*/g, "");

  return path.posix
    .normalize(`/${withoutParameters}`)
    .replace(/^\/+/, "/")
    .replace(/(.)\/$/, "$1")
    .toLowerCase();
}

const isUnder = (
  pathname: string,
  folder: string,
) => folder === "/" || pathname === folder || pathname.startsWith(`${folder}/`);

/** The app's network policy, narrowed to what an Agent's settings allow. Each call starts a count of its own. */
export function limitedPolicy(
  policy: NetworkPolicy,
  config: AgentConfig,
): NetworkPolicy {
  const hosts = linesOf(config.allowedHosts).map((host) => host.toLowerCase());
  const excluded = linesOf(config.excludedPaths).map(plainPath);
  const methods = namesOf(config.allowedMethods).map((method) => method.toUpperCase());
  const { maxRequests, requestsPerSecond } = config;
  let count = 0;
  let nextAt = 0;

  if (
    !hosts.length &&
    !excluded.length &&
    !methods.length &&
    !maxRequests &&
    !requestsPerSecond
  ) {
    return policy;
  }

  return {
    ...policy,
    ...(hosts.length ? { onlyHosts: hosts } : {}),
    beforeRequest: async ({
      method,
      url,
    }) => {
      if (methods.length && !methods.includes(method.toUpperCase())) {
        throw new BlockedUrlError(`${method} requests aren't allowed here, only ${methods.join(", ")}.`);
      }

      const pathname = plainPath(url.pathname);
      if (excluded.some((folder) => isUnder(pathname, folder))) {
        throw new BlockedUrlError(`${url.pathname} is one of the excluded paths.`);
      }

      if (maxRequests && count >= maxRequests) {
        throw new BlockedUrlError(`All ${maxRequests} requests are used up. Finish with what you have.`);
      }

      count++;
      if (requestsPerSecond) {
        const now = Date.now();
        const at = Math.max(now, nextAt);

        nextAt = at + 1000 / requestsPerSecond;
        await sleep(at - now);
      }
    },
  };
}

/** The test accounts an Agent may use whose secret is set. */
export function accountNames(config: AgentConfig): string[] {
  ensureEnvLoaded();

  return namesOf(config.accounts).filter((name) => Boolean(process.env[`${SECRET_PREFIX}${name}`]));
}

/** The header that signs in as a test account, from its secret, such as "Cookie: session=…". */
export function accountHeader(name: string): {
  header: string;
  value: string;
} {
  const secret = requireSecret(name, "account");
  const [, header = "", value = ""] = secret.match(/^([\w-]+):\s*(\S.*)$/) ?? [];
  if (!header) {
    throw new Error(`SECRET_${name} must be a whole header, such as "Authorization: Bearer …" or "Cookie: …".`);
  }

  return { header, value };
}
