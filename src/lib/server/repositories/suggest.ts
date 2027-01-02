import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import type { SuggestedCommands } from "#lib/common/types";

/** How each package manager installs exactly what its lock file says. */
const INSTALL: [lockFile: string, program: string, install: string][] = [
  ["pnpm-lock.yaml", "pnpm", "pnpm install --frozen-lockfile"],
  ["yarn.lock", "yarn", "yarn install --immutable"],
  ["bun.lock", "bun", "bun install --frozen-lockfile"],
  ["package-lock.json", "npm", "npm ci"],
];

/** What `npm init` puts in as the test script. */
const NO_TESTS = /no test specified/;

/** Suggests setup and test commands from the files a repository has. They only run once a person has saved them. */
export async function suggestCommands(folder: string): Promise<SuggestedCommands> {
  const has = async (file: string) =>
    stat(path.join(folder, file)).then(
      () => true,
      () => false,
    );
  const read = (file: string) => readFile(path.join(folder, file), "utf8").catch(() => "");
  const suggested: SuggestedCommands = { setupCommands: [], testCommands: [] };
  const add = (
    setup: string,
    test: string,
  ) => {
    suggested.setupCommands.push(...(setup ? [setup] : []));
    suggested.testCommands.push(...(test ? [test] : []));
  };

  const packageFile = await read("package.json");
  if (packageFile) {
    let test = "";
    try {
      test = (JSON.parse(packageFile) as { scripts?: { test?: string } }).scripts?.test ?? "";
    } catch {
      // Not valid JSON, so there's nothing to go by.
    }

    const locks = await Promise.all(INSTALL.map(([lockFile]) => has(lockFile)));
    const [, program, install] = INSTALL[locks.indexOf(true)] ?? ["", "npm", "npm install"];

    add(install, test && !NO_TESTS.test(test) ? `${program} test` : "");
  }

  if (await has("go.mod")) {
    add("", "go test ./...");
  }

  if (await has("Cargo.toml")) {
    add("", "cargo test");
  }

  if (await has("composer.json")) {
    add("composer install --no-interaction", (await has("phpunit.xml.dist")) ? "vendor/bin/phpunit" : "");
  }

  if (await has("uv.lock")) {
    add("uv sync", "uv run pytest");
  } else if (await has("poetry.lock")) {
    add("poetry install", "poetry run pytest");
  }

  if (!suggested.testCommands.length && /^test:/m.test(await read("Makefile"))) {
    add("", "make test");
  }

  return suggested;
}
