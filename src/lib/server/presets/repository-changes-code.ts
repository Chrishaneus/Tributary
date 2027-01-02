// The Code nodes of presets that change repositories.

/** What the tests say about a change, told apart from failures that were there before it. */
const TEST_RESULT = String.raw`function testResult({ testsBefore, tests }) {
  if (!tests || !tests.commands.length) {
    return "NOT TESTED: no test commands are set up for this repository.";
  }

  if (tests.passed) {
    return testsBefore && !testsBefore.passed ? "Pass (they failed before this change)." : "Pass.";
  }

  return testsBefore && !testsBefore.passed ? "FAIL, but they also failed before this change." : "FAIL. They passed before this change.";
}

// A zero-width space keeps a name in a model's text from notifying someone.
const quiet = (text) => String(text).replace(/@/g, "@\u200b");
`;

/** Puts the changes, their tests and reviews together for the approval, and writes the pull requests' descriptions. */
export const WRITE_UP = `${TEST_RESULT}${String.raw`
const MAX_DIFF_CHARACTERS = 30000;
const MAX_TEST_CHARACTERS = 3000;
const changes = data.changes.map((change, index) => ({
  ...change,
  result: testResult(change),
  // An Agent adds its answer to the item as its summary.
  review: data.reviews[index].summary,
}));
const leftOut = data.all.filter((change) => !change.commit);
const named = (change) => change.title + " (" + change.repository + ")";
const mergeAfter = (change) => (change.after || []).filter((name) => !leftOut.some((other) => named(other) === name));

// A change that wasn't made has no branch on the server, so what was built on it goes where it would have gone.
function baseOf(change) {
  const missing = leftOut.find((other) => other.repository === change.repository && other.branch === change.base);
  return missing ? baseOf(missing) : change.base;
}

const isGood = (change) => change.result.startsWith("Pass");

function described(change) {
  const failed = change.tests ? change.tests.commands.filter((command) => !command.passed) : [];
  const diff = change.diff.length > MAX_DIFF_CHARACTERS
    ? change.diff.slice(0, MAX_DIFF_CHARACTERS) + "\n… (cut; see the branch " + change.branch + " for all of it)"
    : change.diff;
  return [
    "=== " + change.title + " [" + change.repository + "], " + change.files.length + " files",
    "Tests: " + change.result,
    ...failed.map((command) => "$ " + command.command + "\n" + command.output.slice(-MAX_TEST_CHARACTERS)),
    "Review:\n" + change.review,
    diff,
  ].join("\n\n");
}

const bad = changes.filter((change) => !isGood(change));
const problems = [
  ...bad.map((change) => "- " + change.title + ": " + change.result),
  ...leftOut.map((change) => "- " + change.title + ": NOT MADE, see the end."),
];
const warning = problems.length ? "LOOK AT THIS FIRST\n" + problems.join("\n") : "All tests pass.";
const reasons = leftOut.map((change) => "=== Not made: " + change.title + " [" + change.repository + "]\n\n" + change.summary);

return {
  text: [warning, ...bad.map(described), ...changes.filter(isGood).map(described), ...reasons].join("\n\n"),
  rejected: "Nothing was pushed. The changes are still on these branches on this machine:\n"
    + changes.map((change) => "- " + change.branch + " [" + change.repository + "]").join("\n"),
  changes: changes.map(({ diff, ...change }) => ({
    ...change,
    base: baseOf(change),
    // Phabricator gets the diff itself, and wants a test plan; elsewhere the branch is enough.
    sentDiff: change.provider === "phabricator" ? diff : "",
    sentTestPlan: change.provider === "phabricator" ? [change.testPlan, "Tests: " + change.result].filter(Boolean).join("\n") : "",
    prBody: quiet([
      data.origin,
      change.summary,
      ...(mergeAfter(change).length ? ["**Merge after:** " + mergeAfter(change).join(", ")] : []),
      "**Tests:** " + [change.result, change.testPlan].filter(Boolean).join(" "),
      ...(change.rollout ? ["**Release:** " + change.rollout] : []),
      ...(change.undo ? ["**Undo:** " + change.undo] : []),
    ].join("\n\n")),
  })),
};`}`;

/** Goes on with the changes that were made. An Agent can have a good reason to leave one out, which the write-up gives. */
export const KEEP_CHANGED = String.raw`const made = data.filter((change) => change.commit);
if (!made.length) {
  throw new Error("The agent changed no files. It said:\n" + data.map((change) => change.title + ": " + change.summary).join("\n\n"));
}

return made;`;

/** Stops before a model does any work when a repository's server isn't one that changes can be sent to. */
export const CHECK_SERVER = String.raw`if (!data.provider) {
  throw new Error("No pull request can be opened for " + data.repository + ": " + (data.address ? "its server isn't known. Add it under Settings › Git servers." : "it has no remote."));
}

return data;`;

/** Gives each planned change of one repository a branch of its own, or says why there are none. */
export const checkChanges = (
  prefix: string,
  most: number,
) => String.raw`const { copy, plan } = data;
const changes = plan.changes.slice(0, ${most});
const run = Math.random().toString(36).slice(2, 6);
const words = (title) => title.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 40).replace(/^-+|-+$/g, "");
return {
  ready: changes.length > 0,
  text: plan.summary || "There's nothing to change.",
  changes: changes.map((change, index) => ({
    ...change,
    repository: copy.repository,
    base: "",
    branch: "${prefix}-" + run + "/" + [index + 1, words(change.title)].filter(Boolean).join("-"),
  })),
};`;

/** The pull requests that were opened, as a list with links. */
export const LIST_PULL_REQUESTS = String.raw`return data
  .map((change) => "- [" + change.title + "](" + change.pullRequest.url + ") Tests: " + change.result)
  .join("\n");`;
