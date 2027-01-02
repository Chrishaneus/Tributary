import { errorJson } from "#lib/server/http/error-response.ts";
import { readJson } from "#lib/server/http/request-body.ts";
import {
  changeSecret,
  mayChangeSecrets,
  refused,
  secretsAnswer,
} from "#lib/server/secrets";
import { SecretError } from "#lib/server/security";
import type { RequestHandler } from "./$types";

/** Saves a secret's value in the app: { value }. Answers with the secrets that are set. */
export const PUT: RequestHandler = async ({
  params,
  request,
}) => {
  if (!mayChangeSecrets(request)) {
    return refused();
  }

  const body = await readJson<{ value?: unknown } | null>(request);
  try {
    await changeSecret(params.variable, typeof body?.value === "string" ? body.value : "");

    return await secretsAnswer(request);
  } catch (error) {
    return errorJson(error, error instanceof SecretError ? 400 : 500);
  }
};

/** Forgets a secret saved in the app. */
export const DELETE: RequestHandler = async ({
  params,
  request,
}) => {
  if (!mayChangeSecrets(request)) {
    return refused();
  }

  try {
    await changeSecret(params.variable);

    return await secretsAnswer(request);
  } catch (error) {
    return errorJson(error, 500);
  }
};
