import type { APP_SETTINGS } from "#lib/common/constants";

/** A secret that's set, as the browser sees it: never its value. */
export interface SecretSummary {
  /** The variable it's read from, such as SECRET_GITHUB_TOKEN. */
  variable: string;
  /** Where its value comes from: saved in the app, or the environment (.env included), which wins. */
  source: "app" | "environment";
  /** Also saved in the app, where it isn't used because the environment has it. */
  shadowed: boolean;
}

export type AppSettingName = (typeof APP_SETTINGS)[number];

/** The app's own settings as they are now. */
export type AppSettings = Record<
  AppSettingName,
  {
    value: string;
    /** Set by the environment or .env, so it can't be changed in the app. */
    isFixed: boolean;
  }
>;
