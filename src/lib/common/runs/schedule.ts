import { Cron } from "croner";

/** Checks a cron pattern. Returns the next run times, or an error message. */
export function describeSchedule(
  cron: string,
  count = 3,
): { next: Date[] } | { error: string } {
  try {
    const job = new Cron(cron.trim(), { paused: true });
    const next = job.nextRuns(count);

    job.stop();
    if (next.length === 0) {
      return { error: "This schedule never runs." };
    }

    return { next };
  } catch (error) {
    return { error: `The schedule isn't a valid cron pattern: ${(error as Error).message}` };
  }
}
