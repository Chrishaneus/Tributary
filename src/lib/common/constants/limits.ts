// The highest values the node settings accept.

export const MAX_TOKENS_LIMIT = 128_000;
export const MAX_RETRIES = 5;
export const MAX_TIMEOUT_SECONDS = 3600;
export const MAX_WAIT_SECONDS = 3600;
export const MAX_FEED_ITEMS = 100;

/** One week. */
export const MAX_APPROVAL_MINUTES = 7 * 24 * 60;
export const MAX_CODE_SECONDS = 30;
export const MAX_DB_ROWS = 1000;
export const MAX_AGENT_TURNS = 100;
export const MAX_AGENT_REQUESTS = 10_000;
export const MAX_REQUESTS_PER_SECOND = 100;

/** The longest a setup or test command of a repository may take. */
export const MAX_COMMAND_MINUTES = 240;

/** How deep Call workflow nodes may nest. */
export const MAX_CALL_DEPTH = 5;
