import { errorJson } from "#lib/server/http/error-response.ts";
import { mayChangeSettings } from "#lib/server/http/may-change-settings.ts";
import { readJson } from "#lib/server/http/request-body.ts";
import {
  changeSecret,
  refused,
  secretsAnswer,
} from "#lib/server/secrets";
import { SecretError } from "#lib/server/security";
import type { RequestHandler } from "./$types";

/** Saves a secret's value in the app: { value }. Answers with the secrets that are set. */
export const PUT: RequestHandler = async (event) => {
  if (!mayChangeSettings(event)) {
    return refused();
  }

  const body = await readJson<{ value?: unknown } | null>(event.request);
  try {
    await changeSecret(event.params.variable, typeof body?.value === "string" ? body.value : "");

    return await secretsAnswer(event);
  } catch (error) {
    return errorJson(error, error instanceof SecretError ? 400 : 500);
  }
};

/** Forgets a secret saved in the app. */
export const DELETE: RequestHandler = async (event) => {
  if (!mayChangeSettings(event)) {
    return refused();
  }

  try {
    await changeSecret(event.params.variable);

    return await secretsAnswer(event);
  } catch (error) {
    return errorJson(error, 500);
  }
};
