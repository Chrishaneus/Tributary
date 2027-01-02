import { APP_SETTINGS } from "#lib/common/constants";
import { errorJson } from "#lib/server/http/error-response.ts";
import { mayChangeSettings } from "#lib/server/http/may-change-settings.ts";
import { readJson } from "#lib/server/http/request-body.ts";
import { changeSetting, readSettings } from "#lib/server/security";
import { checkSetting, SettingError } from "#lib/server/settings/check-setting.ts";
import type { RequestHandler } from "./$types";
import { json, type RequestEvent } from "@sveltejs/kit";

const answer = (event: Pick<RequestEvent, "request" | "getClientAddress">) =>
  json({
    canEdit: mayChangeSettings(event),
    settings: readSettings(),
  });

/** The app's own settings, and whether this request may change them. */
export const GET: RequestHandler = (event) => answer(event);

/** Changes the settings in the body, by name; an empty value goes back to having none. All or nothing. */
export const PUT: RequestHandler = async (event) => {
  if (!mayChangeSettings(event)) {
    return json(
      {
        message:
          "Settings can only be changed on the machine the app runs on, at a localhost address, or with APP_PASSWORD set.",
      },
      { status: 403 },
    );
  }

  const body = await readJson<Record<string, unknown> | null>(event.request);
  try {
    const changes = APP_SETTINGS.flatMap((name) => {
      const value = body?.[name];
      return typeof value === "string" ? [[name, checkSetting(name, value)] as const] : [];
    });
    for (const [name, value] of changes) {
      await changeSetting(name, value);
    }

    return answer(event);
  } catch (error) {
    return errorJson(error, error instanceof SettingError ? 400 : 500);
  }
};
