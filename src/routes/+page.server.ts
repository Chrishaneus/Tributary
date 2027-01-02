import { PRESETS } from "#lib/server/presets";
import { listWorkflows } from "#lib/server/storage/workflows.ts";
import { APP_PASSWORD, DEFAULT_CLAUDE_MODEL } from "$app/env/private";
import type { PageServerLoad } from "./$types";

export const load: PageServerLoad = async () => ({
  presets: PRESETS,
  saved: await listWorkflows(),
  defaultModel: DEFAULT_CLAUDE_MODEL,
  signInEnabled: Boolean(APP_PASSWORD),
});
