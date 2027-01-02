import { MAX_COMMAND_MINUTES, SECRET_NAME } from "#lib/common/constants";
import { commandProblem } from "#lib/common/repositories/commands.ts";
import type { RepositorySettings } from "#lib/common/types";
import { wholeNumberInRange } from "#lib/common/validation/setting-checks.ts";

const NAME = /^[A-Za-z0-9][\w.-]{0,63}$/;
const HTTP_REMOTE = /^https?:\/\/[^\s/]+\/\S+$/i;
const SSH_REMOTE = /^(?:ssh:\/\/\S+|[\w.-]+@[\w.-]+:\S+)$/i;
const FILE_REMOTE = /^file:\/\/\/\S+$/i;
/** An image's name: an optional server and path, then an optional tag or digest. Never an option for Docker. */
const IMAGE = /^[a-z0-9][\w.-]*(?::\d+)?(?:\/[a-z0-9][\w.-]*)*(?::[\w.-]+)?(?:@sha256:[0-9a-f]{64})?$/;
/** An absolute path, here or on Windows, or one in the home folder. */
const ABSOLUTE_PATH = /^(?:\/|~\/|[A-Za-z]:[\\/])/;

export const isHttpRemote = (remote: string) => HTTP_REMOTE.test(remote);

function nameProblems(
  name: string,
  others: RepositorySettings[],
): string[] {
  if (!NAME.test(name)) {
    return ["The name may only contain letters, digits, dots, dashes and _, and must start with a letter or digit."];
  }

  const isTaken = others.some((other) => other.name.toLowerCase() === name.toLowerCase());

  return isTaken ? [`There's already a repository named "${name}".`] : [];
}

function remoteProblems({
  remote,
  folder,
}: RepositorySettings): string[] {
  if (!remote) {
    return folder ? [] : ["Enter the repository's address, a folder, or both."];
  }

  if (isHttpRemote(remote)) {
    const hasSignIn = /^https?:\/\/[^/]*@/i.test(remote);
    return hasSignIn ? ["Leave the sign-in out of the address, and name a token secret instead."] : [];
  }

  return SSH_REMOTE.test(remote) || FILE_REMOTE.test(remote)
    ? []
    : ["The address must be like https://github.com/owner/name.git or git@github.com:owner/name.git."];
}

function tokenProblems({
  remote,
  tokenSecret,
}: RepositorySettings): string[] {
  if (!tokenSecret) {
    return [];
  }

  if (!SECRET_NAME.test(tokenSecret)) {
    return ["The token secret name may only contain letters, digits and _."];
  }

  return isHttpRemote(remote)
    ? []
    : ["A token only works with an https:// address. Enter that, or leave the token out."];
}

/** What's wrong with a repository's settings, as sentences. `others` are the other repositories set up. */
export function repositoryProblems(
  repository: RepositorySettings,
  others: RepositorySettings[],
): string[] {
  const { name, folder, defaultBranch, setupCommands, testCommands, updateCommands, image, timeoutMinutes } =
    repository;
  const commandProblems = [...setupCommands, ...testCommands, ...updateCommands].map(commandProblem);

  return [
    ...nameProblems(name, others),
    ...remoteProblems(repository),
    ...(folder && !ABSOLUTE_PATH.test(folder) ? ["Enter the folder's whole path, such as /home/me/code/shop."] : []),
    ...(/^-|\s/.test(defaultBranch) ? ["The default branch isn't a branch name."] : []),
    ...tokenProblems(repository),
    ...commandProblems.filter((problem) => problem !== undefined),
    ...(image && !IMAGE.test(image) ? ["The container image must be a name such as node:24."] : []),
    ...(wholeNumberInRange(timeoutMinutes, 1, MAX_COMMAND_MINUTES)
      ? []
      : [`Commands may take 1 to ${MAX_COMMAND_MINUTES} minutes.`]),
  ];
}
