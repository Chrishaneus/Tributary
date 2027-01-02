import { json } from "@sveltejs/kit";

/** The answer when this request may not change the repositories (see mayChangeServers). */
export const refused = () =>
  json(
    {
      message:
        "Repositories can only be changed at a localhost or 127.0.0.1 address, or with APP_PASSWORD set: their commands run programs on this machine.",
    },
    { status: 403 },
  );
