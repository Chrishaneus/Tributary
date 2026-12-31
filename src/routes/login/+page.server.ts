import { fail, redirect } from "@sveltejs/kit";
import { APP_PASSWORD } from "$app/env/private";
import { createSession, passwordMatches, safeNext, SESSION_COOKIE } from "#lib/server/security/auth.ts";
import type { Actions, PageServerLoad } from "./$types";

export const load: PageServerLoad = ({ url }) => {
  if (!APP_PASSWORD) {
    redirect(303, "/");
  }

  return { next: safeNext(url.searchParams.get("next")) };
};

export const actions: Actions = {
  default: async ({
    request,
    cookies,
    url,
  }) => {
    if (!APP_PASSWORD) {
      redirect(303, "/");
    }

    const form = await request.formData();
    const attempt = String(form.get("password") ?? "");
    if (!passwordMatches(APP_PASSWORD, attempt)) {
      // Slows down guessing.
      await new Promise((resolve) => setTimeout(resolve, 1000));
      return fail(400, { wrong: true });
    }

    const session = createSession(APP_PASSWORD);

    cookies.set(SESSION_COOKIE, session.value, {
      path: "/",
      httpOnly: true,
      sameSite: "lax",
      secure: url.protocol === "https:",
      expires: session.expires,
    });
    redirect(303, safeNext(String(form.get("next") ?? "/")));
  },
};
