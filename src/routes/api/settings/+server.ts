import { APP_SETTINGS } from "#lib/common/constants";
import { errorJson } from "#lib/server/http/error-response.ts";
import { readJson } from "#lib/server/http/request-body.ts";
import { mayChangeSecrets } from "#lib/server/secrets";
import { changeSetting, readSettings } from "#lib/server/security";
import { checkSetting, SettingError } from "#lib/server/settings/check-setting.ts";
import type { RequestHandler } from "./$types";
import { json } from "@sveltejs/kit";

const answer = (request: Request) =>
  json({
    canEdit: mayChangeSecrets(request),
    settings: readSettings(),
  });

/** The app's own settings, and whether this request may change them. */
export const GET: RequestHandler = ({ request }) => answer(request);

/** Changes the settings in the body, by name; an empty value goes back to having none. All or nothing. */
export const PUT: RequestHandler = async ({ request }) => {
  if (!mayChangeSecrets(request)) {
    return json(
      { message: "Settings can only be changed at a localhost or 127.0.0.1 address, or with APP_PASSWORD set." },
      { status: 403 },
    );
  }

  const body = await readJson<Record<string, unknown> | null>(request);
  try {
    const changes = APP_SETTINGS.flatMap((name) => {
      const value = body?.[name];
      return typeof value === "string" ? [[name, checkSetting(name, value)] as const] : [];
    });
    for (const [name, value] of changes) {
      await changeSetting(name, value);
    }

    return answer(request);
  } catch (error) {
    return errorJson(error, error instanceof SettingError ? 400 : 500);
  }
};
