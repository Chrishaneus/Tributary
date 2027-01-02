import { json } from "@sveltejs/kit";

/** The answer when this request may not change the repositories (see mayChangeSettings). */
export const refused = () =>
  json(
    {
      message:
        "Repositories can only be changed on the machine the app runs on, at a localhost address, or with APP_PASSWORD set: their commands run programs on this machine.",
    },
    { status: 403 },
  );
