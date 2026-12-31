import path from "node:path";

/**
 * Where a file or folder of the app's own data is: what the environment variable says, or its place in
 * data/. Tests may not use data/, which holds the developer's own workflows, runs and accounts: they get
 * temporary folders from src/lib/testing/setup.ts, and this fails when one is missing.
 */
export function dataPath(
  variable: string,
  fallback: `data/${string}`,
): string {
  const chosen = process.env[variable];
  if (chosen) {
    return path.resolve(chosen);
  }

  if (process.env.VITEST) {
    throw new Error(`A test would have used ${fallback}: set ${variable} to a temporary path.`);
  }

  return path.resolve(fallback);
}
