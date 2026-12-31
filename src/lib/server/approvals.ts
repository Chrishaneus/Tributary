import type { PendingApproval } from "#lib/common/types.ts";

interface Waiting {
  info: PendingApproval;
  resolve: (decision: { approved: boolean; note: string }) => void;
}

/**
 * Approvals waiting for a person, by id. Kept in memory (on globalThis, so a dev-server reload keeps
 * them): a server restart ends the runs that were waiting.
 */
const waiting: Map<string, Waiting> = ((globalThis as { __approvals?: Map<string, Waiting> }).__approvals ??=
  new Map());

/**
 * Waits until someone approves or rejects, the run is cancelled, or `timeoutMinutes` pass.
 * `onWaiting` is called once the approval is listed, with its id.
 */
export function waitForApproval({
  details,
  timeoutMinutes,
  signal,
  onWaiting = () => {},
}: {
  details: Omit<PendingApproval, "id" | "createdAt" | "expiresAt">;
  timeoutMinutes: number;
  signal: AbortSignal;
  onWaiting?: (id: string) => void;
}): Promise<{
  approved: boolean;
  note: string;
}> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      return reject(new Error("Run cancelled."));
    }

    const id = crypto.randomUUID();
    const now = Date.now();
    const info: PendingApproval = {
      ...details,
      id,
      createdAt: new Date(now).toISOString(),
      expiresAt: new Date(now + timeoutMinutes * 60_000).toISOString(),
    };

    const finish = () => {
      clearTimeout(timer);
      signal.removeEventListener("abort", onAbort);
      waiting.delete(id);
    };
    const onAbort = () => {
      finish();
      reject(new Error("Run cancelled."));
    };

    const timer = setTimeout(() => {
      finish();
      reject(
        new Error(`No one approved or rejected within ${timeoutMinutes} minute${timeoutMinutes === 1 ? "" : "s"}.`),
      );
    }, timeoutMinutes * 60_000);

    signal.addEventListener("abort", onAbort, { once: true });
    waiting.set(id, {
      info,
      resolve: (decision) => {
        finish();
        resolve(decision);
      },
    });
    onWaiting(id);
  });
}

/** Records a decision. Returns false when the approval isn't waiting (already decided, timed out, or unknown). */
export function decide(
  id: string,
  approved: boolean,
  note = "",
): boolean {
  const entry = waiting.get(id);
  if (!entry) {
    return false;
  }

  entry.resolve({
    approved,
    note: note.trim(),
  });
  return true;
}

/** Everything waiting for a decision, oldest first. */
export function listApprovals(): PendingApproval[] {
  return [...waiting.values()]
    .map((entry) => entry.info)
    .sort((first, second) => first.createdAt.localeCompare(second.createdAt));
}
