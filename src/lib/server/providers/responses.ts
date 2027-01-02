import { json } from "@sveltejs/kit";

/** Changing providers decides where prompts and which secrets are sent, so it needs the same rights as MCP servers. */
export const refused = () =>
  json(
    {
      message:
        "Providers can only be changed on the machine the app runs on, at a localhost address, or with APP_PASSWORD set: a provider decides where prompts, and its key, are sent.",
    },
    { status: 403 },
  );
