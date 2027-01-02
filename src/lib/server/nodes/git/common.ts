import type {
  Call,
  CiRun,
  GitRequest,
  LinkedRequest,
  Send,
} from "#lib/server/nodes/git/types.ts";

/** The actions that change something, and so need a token. */
export const WRITES = new Set<GitRequest["action"]>([
  "create-issue",
  "comment",
  "comment-pr",
  "create-pr",
  "update-pr",
  "merge-pr",
  "create-release",
]);

/** The most comments read with an issue: as many as one request gives. */
export const MAX_COMMENTS = 100;

/** The requests that mention an issue, or null when the server doesn't say: the issue itself is worth reading anyway. */
export async function linkedOrNull(find: () => Promise<LinkedRequest[]>): Promise<LinkedRequest[] | null> {
  try {
    return await find();
  } catch {
    return null;
  }
}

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

/** Checks the day after which merged requests are listed. */
export function sinceDay(since: string): string {
  const day = need(since, "the day to start after, such as 2027-01-31");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || Number.isNaN(Date.parse(day))) {
    throw new Error(`"${day}" isn't a day. Write it as 2027-01-31.`);
  }

  return day;
}

/** The most failed jobs whose logs are read. */
const MAX_LOGS = 3;
const MAX_LOG_CHARACTERS = 40_000;

// eslint-disable-next-line no-control-regex
const TERMINAL_CODES = /\x1b\[[\d;?]*[A-Za-z]/g;

/** A log's end, where the error is, without terminal colors, GitLab's folding marks, and the time before each line. */
const shortened = (log: string) =>
  log
    .replace(TERMINAL_CODES, "")
    .replace(/section_(?:start|end):\d+:[^\r\n]*\r?/g, "")
    .replace(/^\uFEFF?\d{4}-\d{2}-\d{2}T[\d:.]+Z (?:\d{2}[OE][ +]?)?/gm, "")
    .slice(-MAX_LOG_CHARACTERS);

/** Reads the logs of the first failed jobs, one after the other. */
export async function withLogs(
  jobs: Pick<CiRun["failed"][number], "name" | "steps">[],
  readLog: (index: number) => Promise<string>,
): Promise<CiRun["failed"]> {
  const failed: CiRun["failed"] = [];
  for (const [index, job] of jobs.entries()) {
    failed.push({
      ...job,
      log: index < MAX_LOGS ? shortened(await readLog(index)) : "",
    });
  }

  return failed;
}

/** Sends one call and reads its JSON reply, whose fields `Reply` names. */
export const sendForJson = async <Reply>(
  send: Send,
  call: Call,
): Promise<Reply> => JSON.parse(await send(call)) as Reply;

/** Formats output JSON. */
export const out = (value: unknown) => JSON.stringify(value, null, 2);
