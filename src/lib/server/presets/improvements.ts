// Presets that look through a repository on this machine and open pull requests for what they find.
import { improveRepository } from "#lib/server/presets/repository-changes.ts";

export const dependencyUpdates = improveRepository({
  id: "preset-dependency-updates",
  name: "Dependency updates",
  description:
    "Checks a repository's dependencies for updates and known security problems, and opens tested draft pull requests: the safe ones together, each risky one apart.",
  prefix: "dependencies",
  mostChanges: 5,
  origin: "Updates dependencies.",
  look: {
    httpTool: true,
    allowedHosts: [
      "api.osv.dev",
      "registry.npmjs.org",
      "pypi.org",
      "proxy.golang.org",
      "crates.io",
      "repo.packagist.org",
      "rubygems.org",
    ].join("\n"),
    allowedMethods: "GET, POST",
    maxRequests: 150,
    requestsPerSecond: 5,
    maxTurns: 60,
    task: `List this repository's direct dependencies that should be updated.

Read its manifests and lock files for the versions in use. Look up the newest versions in the package registries, such as https://registry.npmjs.org/<name>/latest or https://pypi.org/pypi/<name>/json, and known security problems with a POST to https://api.osv.dev/v1/query ({"version": "1.2.3", "package": {"name": "…", "ecosystem": "npm"}}). Start with those that have security problems or are furthest behind.

For each: the version now and the newest, known security problems by id, whether it's a major version, and where the code uses it in ways that a new version may break. Say which ones you didn't get to.`,
  },
  plan: `Plan the dependency updates.
- Security fixes first.
- Put minor and patch updates that are unlikely to break anything in one change.
- Each major version, and anything the code depends on closely, is a change of its own, with what has to be adapted.
- Name the exact versions. In each change's instructions, say to edit the manifests, then run update_dependencies for the lock files, and never to edit a lock file by hand.`,
});

export const docsCheck = improveRepository({
  id: "preset-docs-check",
  name: "Docs check",
  description:
    "Finds where a repository's documentation no longer matches its code, and opens a draft pull request that corrects it.",
  prefix: "docs",
  mostChanges: 1,
  origin: "Corrects documentation that no longer matches the code.",
  look: {
    task: `Find where this repository's documentation is wrong: the README, files in documentation folders, example settings and comments on public functions.

Check what can be checked against the code: commands, options and their defaults, settings and environment variables, file paths, function names and parameters, examples, and supported versions. For each mistake: the file and the sentence, what the code does instead and where, and the right text. Leave out style and wording. Don't report what you couldn't confirm in the code.`,
  },
  plan: "Plan one change that corrects the documentation, with every confirmed mistake in its instructions. Only documentation changes, never code: if the code looks wrong instead, leave it out and say so in the summary.",
});

export const missingTests = improveRepository({
  id: "preset-missing-tests",
  name: "Add missing tests",
  description:
    "Finds important code without tests in a repository, and opens draft pull requests that add them without changing what the code does.",
  prefix: "tests",
  mostChanges: 3,
  origin: "Adds tests for code that had none. What the code does is unchanged.",
  look: {
    task: `Find the code in this repository that most needs tests and has none or few.

Look at how the tests are written and run here. Then compare the code with its tests. What matters most: logic with many cases, money, permissions, parsing, and code that other code relies on. For at most ten places: the file and function, what it does, the cases that aren't tested, and which existing test file is the best example to follow. Mention behavior that looks like a bug.`,
  },
  plan: `Plan the tests to add, one change per area of the code.
- List the cases, and the existing tests to follow.
- The instructions must say that only test files may change, and that a test describes what the code does today. Where that looks like a bug, leave the test out and report it in the pull request's summary.`,
});
