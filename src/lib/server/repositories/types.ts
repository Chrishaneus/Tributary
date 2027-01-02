import type { TextResult } from "#lib/server/engine/types.ts";

/** A worktree the app made for one change, as kept beside it. */
export interface Workspace {
  id: string;
  /** The repository's name in the settings. */
  repository: string;
  /** Its "owner/name" on the server it came from, as Git nodes take it; empty when that isn't known. */
  project: string;
  /** The remote's address, without any sign-in in it; empty when it has no remote. */
  address: string;
  /** Empty for a copy that's only for reading. */
  branch: string;
  /** The branch it started from, and will usually be merged into. */
  base: string;
  baseCommit: string;
  defaultBranch: string;
  /** The worktree. */
  folder: string;
  /** The repository the worktree belongs to: the person's own, or the app's clone. */
  repositoryFolder: string;
  createdAt: string;
  /** What was last pushed, if anything was. */
  pushedCommit?: string;
}

export interface ProgramRun {
  program: string;
  args: string[];
  cwd: string;
  env: Record<string, string>;
  signal: AbortSignal;
  timeoutMs: number;
  /** The most characters kept of each stream. */
  maxCharacters: number;
  /** Which part of a longer output is kept. */
  keep: "start" | "end";
}

export interface ProgramResult {
  /** Null when it was stopped. */
  exitCode: number | null;
  stdout: string;
  /** What it wrote to either stream, in order. */
  output: string;
  isCut: boolean;
  timedOut: boolean;
}

/** Runs one command, already split into its parts, within the settings' time limit. */
export type CommandRunner = (command: string[]) => Promise<ProgramResult>;

/** One setup or test command, once it has run. */
export interface CommandResult {
  command: string;
  passed: boolean;
  exitCode: number | null;
  seconds: number;
  timedOut: boolean;
  /** The end of what it wrote. */
  output: string;
}

/** A remote, and how to sign in to it. */
export interface Remote {
  address: string;
  /** Empty: git's own sign-in on this machine. */
  token: string;
}

export interface NewWorkspace {
  repository: string;
  /** Empty for a copy that's only for reading. */
  branch: string;
  /** Empty for the default branch. */
  base: string;
  signal: AbortSignal;
  onProgress: (line: string) => void;
}

/** A repository that's set up, as the "list" action gives it. */
export interface ListedRepository {
  repository: string;
  project: string;
  address: string;
  /** The kind of server it's on: github, gitlab or phabricator; empty for one the app doesn't know. */
  provider: string;
  folder: string;
  hasTests: boolean;
}

/** What a Local repository node gives: its text, and the fields it adds to an item when it runs once per item. */
export type RepositoryResult = TextResult & { itemFields: Record<string, unknown> };
