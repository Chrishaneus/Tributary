import { runsSettled } from "#lib/server/engine/run-and-record.ts";
import { stopAllMessageTriggers } from "#lib/server/messages/message-triggers.ts";
import { closeAll } from "#lib/server/mcp/client.ts";
import { stopAllSchedules } from "#lib/server/engine/scheduler.ts";
import { closeHistoryDb } from "#lib/server/storage/history-db.ts";

/** What adapter-node's server and this app's own (scripts/start.js, the desktop app) say once they've stopped listening. */
const SERVER_STOPPED = "sveltekit:shutdown";
/** What the server process waits for before it exits. */
const APP_CLOSED = "tributary:closed";

/** How long stopped runs get to reach their history, and MCP servers to close, before the process ends anyway. */
const CLOSE_LIMIT_MS = 3000;

/** Resolves when `work` does, fails or takes longer than CLOSE_LIMIT_MS. */
async function withinLimit(work: Promise<unknown>): Promise<void> {
  let timer: NodeJS.Timeout | undefined;
  const limit = new Promise<void>((resolve) => (timer = setTimeout(resolve, CLOSE_LIMIT_MS)));

  await Promise.race([work.catch(() => {}), limit]);
  clearTimeout(timer);
}

/** Stops the runs that schedules and messages started, then closes the MCP connections (and the programs started for them) and the database. */
export async function closeApp(): Promise<void> {
  stopAllSchedules();
  stopAllMessageTriggers();
  await withinLimit(runsSettled());
  await withinLimit(closeAll());
  closeHistoryDb();
}

/** Closes everything once the server stops listening, then says so. */
export function closeOnShutdown(): void {
  const events: NodeJS.EventEmitter = process;
  events.once(SERVER_STOPPED, async () => {
    await closeApp().catch((error) => console.error("Couldn't close everything:", error));
    events.emit(APP_CLOSED);
  });
}
