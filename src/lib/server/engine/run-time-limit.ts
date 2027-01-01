/**
 * How long a run that a schedule or a message started may take, from SCHEDULED_RUN_TIMEOUT_MINUTES; no
 * limit when unset, since a run can wait days for an Approval.
 */
function runTimeLimit(): number | undefined {
  const minutes = Number(process.env.SCHEDULED_RUN_TIMEOUT_MINUTES);
  return Number.isFinite(minutes) && minutes > 0 ? minutes * 60_000 : undefined;
}

/** A signal for such a run: `signal`, and the time limit if there is one. */
export function automaticRunSignal(signal: AbortSignal): AbortSignal {
  const limit = runTimeLimit();

  return limit ? AbortSignal.any([signal, AbortSignal.timeout(limit)]) : signal;
}
