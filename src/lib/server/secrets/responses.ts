import { mayChangeSettings } from "#lib/server/http/may-change-settings.ts";
import { listSecrets, secretsFile } from "#lib/server/security";
import { canEncrypt } from "#lib/server/storage/cipher.ts";
import { json, type RequestEvent } from "@sveltejs/kit";

export const refused = () =>
  json(
    {
      message:
        "Secrets can only be changed on the machine the app runs on, at a localhost address, or with APP_PASSWORD set.",
    },
    { status: 403 },
  );

/** The secrets that are set, never their values. */
export const secretsAnswer = async (event: Pick<RequestEvent, "request" | "getClientAddress">) =>
  json({
    file: secretsFile(),
    isEncrypted: canEncrypt(),
    canEdit: mayChangeSettings(event),
    secrets: await listSecrets(),
  });
