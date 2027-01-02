import { mayChangeServers } from "#lib/server/mcp/config-file.ts";
import { listSecrets, secretsFile } from "#lib/server/security";
import { canEncrypt } from "#lib/server/storage/cipher.ts";
import { APP_PASSWORD } from "$app/env/private";
import { json } from "@sveltejs/kit";

/** Whether this request may change secrets: the same rights as for MCP servers and providers. */
export const mayChangeSecrets = (request: Request) =>
  mayChangeServers(request.headers.get("host"), Boolean(APP_PASSWORD));

export const refused = () =>
  json(
    { message: "Secrets can only be changed at a localhost or 127.0.0.1 address, or with APP_PASSWORD set." },
    { status: 403 },
  );

/** The secrets that are set, never their values. */
export const secretsAnswer = async (request: Request) =>
  json({
    file: secretsFile(),
    isEncrypted: canEncrypt(),
    canEdit: mayChangeSecrets(request),
    secrets: await listSecrets(),
  });
