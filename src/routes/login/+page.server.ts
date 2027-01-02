import {
  countWrongPassword,
  createSession,
  forgetWrongPasswords,
  mustWait,
  passwordMatches,
  safeNext,
  SESSION_COOKIE,
} from "#lib/server/security";
import { APP_PASSWORD } from "$app/env/private";
import type { Actions, PageServerLoad } from "./$types";
import { fail, redirect } from "@sveltejs/kit";

export const load: PageServerLoad = ({ url }) => {
  if (!APP_PASSWORD) {
    redirect(303, "/");
  }

  return { next: safeNext(url.searchParams.get("next")) };
};

/** Who is signing in. Unknown when ADDRESS_HEADER names a header the proxy doesn't send; those count together. */
function addressOf(getClientAddress: () => string): string {
  try {
    return getClientAddress();
  } catch {
    return "unknown";
  }
}

export const actions: Actions = {
  default: async ({
    request,
    cookies,
    url,
    getClientAddress,
  }) => {
    if (!APP_PASSWORD) {
      redirect(303, "/");
    }

    const form = await request.formData();
    const attempt = String(form.get("password") ?? "");
    // Checked after reading the form, right before the password, so attempts sent together all count.
    const address = addressOf(getClientAddress);
    if (mustWait(address)) {
      return fail(429, { mustWait: true });
    }

    if (!passwordMatches(APP_PASSWORD, attempt)) {
      countWrongPassword(address);
      // Slows down guessing.
      await new Promise((resolve) => setTimeout(resolve, 1000));
      return fail(400, { wrong: true });
    }

    forgetWrongPasswords(address);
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
