import { redirect } from "@sveltejs/kit";
import { SESSION_COOKIE } from "#lib/server/security";
import type { RequestHandler } from "./$types";

export const POST: RequestHandler = ({ cookies }) => {
  cookies.delete(SESSION_COOKIE, { path: "/" });
  redirect(303, "/login");
};
