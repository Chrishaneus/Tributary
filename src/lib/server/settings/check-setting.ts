import { MAX_SECRET_CHARACTERS } from "#lib/common/constants";
import type { AppSettingName } from "#lib/common/types";
import { readGitServers } from "#lib/server/nodes/git";

/** A setting that can't be saved as it is; the message says what to fix. */
export class SettingError extends Error {}

const parts = (
  text: string,
  separator: RegExp,
) =>
  text
    .split(separator)
    .map((part) => part.trim())
    .filter(Boolean);

function checkHosts(text: string): string {
  const hosts = parts(text, /[\s,]+/).map((host) => host.toLowerCase());
  const wrong = hosts.find((host) => !/^[a-z0-9._-]+$/.test(host) || !URL.canParse(`http://${host}`));
  if (wrong) {
    throw new SettingError(`"${wrong}" isn't a host. Write names such as api.example.com, without https:// or a path.`);
  }

  return hosts.join(",");
}

function checkGitServers(text: string): string {
  const entries = parts(text, /[;\n]+/);
  const joined = entries.join("; ");
  try {
    readGitServers(joined);
  } catch (error) {
    throw new SettingError((error as Error).message, { cause: error });
  }

  return joined;
}

const CHECKS: Record<AppSettingName, (text: string) => string> = {
  HTTP_ALLOWED_HOSTS: checkHosts,
  HTTP_BLOCK_PRIVATE: (text) => (text === "1" ? "1" : ""),
  GIT_SERVERS: checkGitServers,
};

/** A setting's value as it's saved; throws a SettingError that says what's wrong with it. */
export function checkSetting(
  name: AppSettingName,
  value: string,
): string {
  if (value.length > MAX_SECRET_CHARACTERS || value.includes("\0")) {
    throw new SettingError("That's too long.");
  }

  return CHECKS[name](value.trim());
}
