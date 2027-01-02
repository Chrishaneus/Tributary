import { hideSecrets } from "#lib/server/security";
import { json } from "@sveltejs/kit";

/** What an error says, with secrets hidden: a server's error can quote what it was sent. */
export const safeMessage = (error: unknown) => hideSecrets(error instanceof Error ? error.message : String(error));

/** An error (or its description) as a JSON answer, with secrets hidden. */
export const errorJson = (
  error: unknown,
  status: number,
) => json({ message: safeMessage(error) }, { status });
