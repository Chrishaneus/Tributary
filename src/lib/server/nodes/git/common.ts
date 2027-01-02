import type { GitRequest } from "#lib/server/nodes/git/types.ts";

/** The actions that change something, and so need a token. */
export const WRITES = new Set<GitRequest["action"]>([
  "create-issue",
  "comment",
  "comment-pr",
  "create-pr",
  "update-pr",
  "merge-pr",
]);

/** The most comments read with an issue: as many as one request gives. */
export const MAX_COMMENTS = 100;

/** Returns the trimmed value, or throws asking for `what`. */
export function need(
  value: string,
  what: string,
): string {
  if (!value.trim()) {
    throw new Error(`Enter ${what}.`);
  }

  return value.trim();
}

/** Checks an issue or pull request number. */
export const issueNumber = (number: string) => {
  const value = need(number, "the issue or pull request number");
  if (!/^\d+$/.test(value)) {
    throw new Error(`"${value}" isn't an issue or pull request number.`);
  }

  return value;
};

/** Throws when an update would change nothing. */
export function needSomeChange(request: GitRequest) {
  if (
    !request.title.trim() &&
    !request.body.trim() &&
    !request.targetBranch.trim() &&
    !request.state
  ) {
    throw new Error("Enter at least one change: a new title, description, target branch, or close or reopen.");
  }
}

/** Parses a JSON reply. */
export const json = (text: string) => JSON.parse(text) as Record<string, unknown> & Record<string, unknown>[];
/** Formats output JSON. */
export const out = (value: unknown) => JSON.stringify(value, null, 2);
