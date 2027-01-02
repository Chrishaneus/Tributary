/** A repository that Local repository nodes may work on, as set up under Settings › Repositories. */
export interface RepositorySettings {
  /** What nodes call it. */
  name: string;
  /** The address to fetch from and push to. Empty uses the folder's "origin". */
  remote: string;
  /** A copy on this machine. Empty: the app keeps a clone of its own. */
  folder: string;
  /** The branch to start from. Empty asks the remote. */
  defaultBranch: string;
  /** The secret with the token for an http(s) remote. Empty uses git's own sign-in on this machine. */
  tokenSecret: string;
  /** Run in each new worktree, in order, such as "npm ci". */
  setupCommands: string[];
  /** Run to test a change, in order, such as "npm test". */
  testCommands: string[];
  /** An Agent may run these after it changes dependencies, to install them and refresh the lock files. */
  updateCommands: string[];
  /** The Docker image to run the commands in, such as "node:24". Empty runs them as the person who runs the app. */
  image: string;
  /** Whether test commands in a container get the network. Setup and update commands always do. */
  testNetwork: boolean;
  /** Minutes each command may take. */
  timeoutMinutes: number;
}

/** Commands that fit the files a repository has. */
export type SuggestedCommands = Pick<RepositorySettings, "setupCommands" | "testCommands" | "updateCommands">;

/** What checking a repository's settings found. */
export interface RepositoryCheck {
  message: string;
  /** From the files in its folder; none without one. */
  suggested: SuggestedCommands;
}
