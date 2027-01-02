// The Code nodes of the Ticket to pull requests preset. What decides where code goes is checked here, not by a model:
// repositories that exist, an order without loops, and branch names.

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

const away = found.find((repository) => !repository.provider);
if (away) {
  throw new Error(away.address
    ? away.repository + " is on a Git server this app doesn't know. Add it under Settings › Git servers."
    : away.repository + " has no address on a server, so no pull request can be opened for it.");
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

// The person decides what an earlier pull request means for this plan, so it comes before all else.
const linked = data.ticket.pullRequests;
const byState = ["open", "merged", "closed"].flatMap((state) => (linked ?? []).filter((pull) => pull.state === state));
const earlier = byState.length
  ? [
      "LOOK AT THIS FIRST\nPull requests that already mention this ticket:\n"
        + list(byState.map((pull) => pull.state + (pull.state === "open" && pull.draft ? " draft" : "") + ": " + pull.title + " " + pull.url))
        + "\nThis plan doesn't build on them. If one already makes the change, reject the plan.",
    ]
  : [];
const unknown = linked ? [] : ["Couldn't check whether the ticket already has pull requests."];
const text = [
  ...earlier,
  ...unknown,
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

/** The comment on the ticket: the pull requests in the order to merge them, and what's left for later. */
export const WRITE_COMMENT = String.raw`const quiet = (text) => String(text).replace(/@/g, "@\u200b");
const line = (change, index) =>
  (index + 1) + ". [" + quiet(change.title) + "](" + change.pullRequest.url + ") in " + change.repository + ". Tests: " + change.result;
return [
  data.changes.length === 1 ? "The change is ready for review:" : "The changes are ready for review. Merge them in this order:",
  data.changes.map(line).join("\n"),
  ...(data.plan.followUps.length ? ["Left for later:\n" + data.plan.followUps.map((text) => "- " + quiet(text)).join("\n")] : []),
].join("\n\n");`;
