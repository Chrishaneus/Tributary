import { errorJson } from "#lib/server/http/error-response.ts";
import { secretsAnswer } from "#lib/server/secrets";
import type { RequestHandler } from "./$types";

/** Which secrets are set and where, never their values. */
export const GET: RequestHandler = async (event) => {
  try {
    return await secretsAnswer(event);
  } catch (error) {
    return errorJson(error, 500);
  }
};
