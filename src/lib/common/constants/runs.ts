/** Runs kept per workflow by default; older ones are deleted. RUNS_KEEP_PER_WORKFLOW changes it. */
export const MAX_RUNS_PER_WORKFLOW = 200;

/** Node inputs longer than this are shortened in run events and history. */
export const INPUT_PREVIEW_CHARACTERS = 20_000;

/** Tool call arguments and results longer than this are shortened in run events and history. */
export const TOOL_PREVIEW_CHARACTERS = 4_000;
