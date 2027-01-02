// The Code nodes of the Ticket to pull requests preset. What decides where code goes is checked here, not by a model:
// repositories that exist, an order without loops, and branch names.

/** Reads the first line, an issue's address on GitHub, and returns one part of it. */
export const fromTicketAddress = (part: "repo" | "number") => String.raw`const [address] = input.trim().split("\n");
const match = address.trim().match(/^https?:\/\/[^\/\s]+\/([\w.-]+\/[\w.-]+)\/issues\/(\d+)(?:[\/?#].*)?$/);
if (!match) {
  throw new Error("Enter an issue's address on the first line, such as https://github.com/owner/name/issues/42.");
}

const [, repo, number] = match;
return ${part};`;

/** The repositories to work on, when the person names any: one per line after the address. */
export const NAMED_REPOSITORIES = String.raw`const [, ...lines] = input.trim().split("\n");
return lines.map((line) => line.trim()).filter(Boolean);`;

/** Takes the repositories the person named, or else the model's choice of those that are set up. */
export const CHECK_REPOSITORIES = String.raw`const MAX_REPOSITORIES = 5;
if (!data.known.length) {
  throw new Error("No repository is set up yet. Add one under Settings › Repositories.");
}

const plain = (text) => text.toLowerCase().replace(/(.)\/+$/, "$1").replace(/\.git$/, "");
const find = (wanted) =>
  data.known.find(({ repository, project, address, folder }) =>
    [repository, project, address, folder].some((name) => name && plain(name) === plain(wanted)),
  );
const missing = data.named.filter((name) => !find(name));
if (missing.length) {
  throw new Error("Not set up under Settings › Repositories: " + missing.join(", "));
}

const names = data.named.length ? data.named : data.choice.repositories.filter(find);
const found = [...new Set(names.map(find))];
const questions = data.choice.questions;
if (!found.length && !questions.length) {
  questions.push("Which repository is this for? None of those under Settings › Repositories seems to fit.");
}

const away = found.find((repository) => !repository.project);
if (away) {
  throw new Error(away.repository + " has no address on a server, so no pull request can be opened for it.");
}

return {
  ready: !questions.length,
  text: "The ticket needs answers first. Nothing was changed.\n\n" + questions.map((text) => "- " + text).join("\n"),
  items: found.slice(0, MAX_REPOSITORIES).map(({ repository, hasTests }) => ({ repository, hasTests })),
};`;

/** Checks the plan, puts the changes in order, and gives each a branch and the branch it starts from. */
export const CHECK_PLAN = String.raw`const MAX_CHANGES = 8;
const { plan, items, number } = data;
const list = (lines) => lines.map((text) => "- " + text).join("\n");
if (plan.questions.length || !plan.changes.length) {
  return {
    ready: false,
    text: plan.questions.length
      ? "The ticket needs answers first. Nothing was changed.\n\n" + list(plan.questions)
      : "There's nothing to change for this ticket.\n\n" + plan.summary,
  };
}

if (plan.changes.length > MAX_CHANGES) {
  throw new Error("The plan has " + plan.changes.length + " changes; at most " + MAX_CHANGES + " are made at once. Split the ticket.");
}

const byId = new Map(plan.changes.map((change) => [change.id, change]));
if (byId.size !== plan.changes.length) {
  throw new Error("The plan uses the same id for two changes.");
}

for (const change of plan.changes) {
  if (!items.some(({ repository }) => repository === change.repository)) {
    throw new Error("The plan names a repository that wasn't looked at: " + change.repository);
  }

  const unknown = change.dependsOn.find((id) => !byId.has(id));
  if (unknown !== undefined) {
    throw new Error(change.id + " depends on " + unknown + ", which isn't in the plan.");
  }
}

// Each change after those it depends on, otherwise in the plan's order.
const ordered = [];
while (ordered.length < plan.changes.length) {
  const next = plan.changes.find(
    (change) => !ordered.includes(change) && change.dependsOn.every((id) => ordered.includes(byId.get(id))),
  );
  if (!next) {
    throw new Error("Some changes in the plan depend on each other in a circle.");
  }

  ordered.push(next);
}

// A new name each time, so a second run of the same ticket doesn't meet the first one's branches.
const run = Math.random().toString(36).slice(2, 6);
const branches = new Map(
  ordered.map((change, index) => {
    const words = change.title.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 40).replace(/^-+|-+$/g, "");
    return [change.id, "ticket-" + number + "-" + run + "/" + (index + 1) + (words ? "-" + words : "")];
  }),
);

// Changes that build on each other in one repository are stacked. A branch starts from one other only, so where a
// change needs several, all of that repository's changes go on top of each other.
const inSameRepository = (change) => change.dependsOn.map((id) => byId.get(id)).filter((other) => other.repository === change.repository);
function baseOf(change) {
  const own = ordered.filter((other) => other.repository === change.repository);
  const before = own.some((other) => inSameRepository(other).length > 1)
    ? own[own.indexOf(change) - 1]
    : inSameRepository(change)[0];
  return before ? branches.get(before.id) : "";
}

const changes = ordered.map((change) => ({
  ...change,
  branch: branches.get(change.id),
  base: baseOf(change),
  after: change.dependsOn.map((id) => byId.get(id).title + " (" + byId.get(id).repository + ")"),
}));
const text = [
  plan.summary,
  ...changes.map((change, index) =>
    [
      (index + 1) + ". " + change.title + " [" + change.repository + "]",
      change.instructions,
      "Why it's separate: " + change.reason,
      ...(change.after.length ? ["After: " + change.after.join(", ")] : []),
      "Tests: " + change.testPlan,
      "Release: " + change.rollout,
      "Undo: " + change.undo,
    ].join("\n"),
  ),
  ...(plan.followUps.length ? ["Later, not now:\n" + list(plan.followUps)] : []),
].join("\n\n");

return { ready: true, text, changes, followUps: plan.followUps };`;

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
  review: data.reviews[index],
}));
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
const warning = bad.length
  ? "LOOK AT THIS FIRST\n" + bad.map((change) => "- " + change.title + ": " + change.result).join("\n")
  : "All tests pass.";

return {
  text: [warning, ...bad.map(described), ...changes.filter(isGood).map(described)].join("\n\n"),
  rejected: "Nothing was pushed. The changes are still on these branches on this machine:\n"
    + changes.map((change) => "- " + change.branch + " [" + change.repository + "]").join("\n"),
  changes: changes.map(({ diff, ...change }) => ({
    ...change,
    prBody: quiet([
      "For " + data.url + ".",
      change.summary,
      ...(change.after.length ? ["**Merge after:** " + change.after.join(", ")] : []),
      "**Tests:** " + change.result + " " + change.testPlan,
      "**Release:** " + change.rollout,
      "**Undo:** " + change.undo,
    ].join("\n\n")),
  })),
};`}`;

/** The comment on the ticket: the pull requests in the order to merge them, and what's left for later. */
export const WRITE_COMMENT = String.raw`const quiet = (text) => String(text).replace(/@/g, "@\u200b");
const line = (change, index) =>
  (index + 1) + ". [" + quiet(change.title) + "](" + change.pullRequest.url + ") in " + change.repository + ". Tests: " + change.result;
return [
  data.changes.length === 1 ? "A draft pull request is ready for review:" : "Draft pull requests are ready for review. Merge them in this order:",
  data.changes.map(line).join("\n"),
  ...(data.plan.followUps.length ? ["Left for later:\n" + data.plan.followUps.map((text) => "- " + quiet(text)).join("\n")] : []),
].join("\n\n");`;
