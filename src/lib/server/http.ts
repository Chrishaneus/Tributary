import { error } from "@sveltejs/kit";

/**
 * Reads a JSON request body. Requiring the JSON content type means a cross-site page
 * can't send these requests without a CORS preflight, which this app never allows.
 */
export async function readJson<T>(request: Request): Promise<T> {
  if (!request.headers.get("content-type")?.includes("application/json")) {
    error(415, "Expected a JSON request body");
  }
  try {
    return (await request.json()) as T;
  } catch {
    error(400, "The request body is not valid JSON");
  }
}
