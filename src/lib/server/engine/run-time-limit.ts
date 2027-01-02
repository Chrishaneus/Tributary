/**
 * How long a run that a schedule or a message started may take, from SCHEDULED_RUN_TIMEOUT_MINUTES; no
 * limit when unset, since a run can wait days for an Approval.
 */
function runTimeLimit(): number | undefined {
  const minutes = Number(process.env.SCHEDULED_RUN_TIMEOUT_MINUTES);
  return Number.isFinite(minutes) && minutes > 0 ? minutes * 60_000 : undefined;
}

/** Why a run was stopped from outside: its time limit, or someone cancelled it. */
export function stopReason(signal: AbortSignal): string {
  const limit = runTimeLimit();
  // What AbortSignal.timeout gives as its reason; a person or a shutdown gives another.
  const isTimeUp = (signal.reason as Error | undefined)?.name === "TimeoutError";
  if (!isTimeUp || !limit) {
    return "Run cancelled.";
  }

  const minutes = limit / 60_000;

  return `The run took longer than its limit of ${minutes} minute${minutes === 1 ? "" : "s"} (SCHEDULED_RUN_TIMEOUT_MINUTES), so it was stopped.`;
}

/** A signal for such a run: `signal`, and the time limit if there is one. */
export function automaticRunSignal(signal: AbortSignal): AbortSignal {
  const limit = runTimeLimit();

  return limit ? AbortSignal.any([signal, AbortSignal.timeout(limit)]) : signal;
}
