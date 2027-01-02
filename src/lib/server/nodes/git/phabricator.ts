// Phabricator (and Phorge, its community fork) through the Conduit API. Revisions in Differential stand in
// for pull requests and tasks in Maniphest for issues. A revision is made from a raw diff rather than a
// branch, and "Read a file" isn't offered here.
import { hideValue } from "#lib/server/http/http-reply.ts";
import {
  MAX_COMMENTS,
  linkedOrNull,
  need,
  needSomeChange,
  out,
  sendForJson,
  sinceDay,
} from "#lib/server/nodes/git/common.ts";
import type {
  ConduitReply,
  GitProvider,
  GitRun,
  LinkedRequest,
  GitRequest,
  Send,
  Phabricator,
} from "#lib/server/nodes/git/types.ts";

/** A task or revision as T12 / D34. A bare number counts as `defaultPrefix`. */
export function objectName(
  value: string,
  defaultPrefix: "T" | "D" | null,
  what: string,
): string {
  const trimmed = need(value, what);
  const [, letter, number] = /^([TD])?(\d+)$/i.exec(trimmed) ?? [];
  const prefix = letter?.toUpperCase() ?? defaultPrefix;
  if (!number || !prefix) {
    throw new Error(
      defaultPrefix
        ? `"${trimmed}" isn't a ${defaultPrefix === "D" ? "revision (D34)" : "task (T12)"}.`
        : `"${trimmed}" isn't a task or revision. Use T12 for a task or D34 for a revision.`,
    );
  }

  if (defaultPrefix && prefix !== defaultPrefix) {
    throw new Error(`"${trimmed}" isn't a ${defaultPrefix === "D" ? "revision (D34)" : "task (T12)"}.`);
  }

  return `${prefix}${number}`;
}

/**
 * Calls a Conduit method. Parameters go as one JSON value, with the token inside, the way Conduit's
 * own clients send them. Conduit answers 200 with error_code set when a call fails.
 */
async function conduit({
  send,
  token,
  method,
  params,
}: {
  send: Send;
  token: string;
  method: string;
  params: Record<string, unknown>;
}) {
  const form = new URLSearchParams({
    params: JSON.stringify({
      ...params,
      __conduit__: { token },
    }),
    output: "json",
    __conduit__: "1",
  });
  const reply = await sendForJson<ConduitReply>(send, {
    method: "POST",
    path: `/api/${method}`,
    form,
  });
  if (reply.error_code) {
    const hint = /token|auth|session/i.test(String(reply.error_code)) ? " Check the API token." : "";
    // A bad token comes back quoted in error_info.
    const info = hideValue(String(reply.error_info ?? ""), token);

    throw new Error(`Phabricator answered ${String(reply.error_code)}: ${info}${hint}`);
  }

  return reply.result;
}

/** Conduit's *.search methods return { data: [...] }. */
const found = (result: Record<string, unknown>) => (result.data as Record<string, unknown>[] | undefined) ?? [];

/** Remarkup text, which some versions return as { raw }. */
const text = (value: unknown) =>
  typeof value === "object" && value !== null ? (value as { raw?: string }).raw : (value as string | undefined);

const status = (fields: Record<string, unknown>) => (fields.status as { value?: string } | undefined)?.value;

/** A repository's PHID, from that, its short name, callsign or number. Empty for none. */
async function repositoryPhid(
  repo: string,
  { call }: Phabricator,
): Promise<string> {
  const wanted = repo.trim();
  if (!wanted || wanted.startsWith("PHID-REPO-")) {
    return wanted;
  }

  const constraints = [
    ...(/^\d+$/.test(wanted) ? [{ ids: [Number(wanted)] }] : []),
    { shortNames: [wanted] },
    ...(/^[A-Z]+$/.test(wanted) ? [{ callsigns: [wanted] }] : []),
  ];
  for (const constraint of constraints) {
    const [repository] = found(await call("diffusion.repository.search", { constraints: constraint }));
    if (repository) {
      return String(repository.phid);
    }
  }

  throw new Error(
    `Phabricator has no repository "${wanted}", or the token can't see it. Use its short name, callsign or PHID.`,
  );
}

/** The revisions that landed after a day. Phabricator tells when one last changed, not when it landed. */
async function listLanded(
  request: GitRequest,
  server: Phabricator,
): Promise<string> {
  const DAY_SECONDS = 24 * 60 * 60;
  const since = Date.parse(sinceDay(request.since)) / 1000 + DAY_SECONDS;
  const repository = await repositoryPhid(request.repo, server);
  const revisions = found(
    await server.call("differential.revision.search", {
      constraints: {
        statuses: ["published"],
        modifiedStart: since,
        ...(repository ? { repositoryPHIDs: [repository] } : {}),
      },
      limit: 100,
    }),
  );

  return out(
    revisions.map((revision) => {
      const fields = (revision.fields ?? {}) as Record<string, unknown>;
      return {
        number: `D${revision.id}`,
        title: fields.title,
        url: (fields.uri as string | undefined) ?? server.url(`D${revision.id}`),
        labels: [],
        body: text(fields.summary) ?? "",
      };
    }),
  );
}

async function createRevision(
  request: GitRequest,
  server: Phabricator,
): Promise<string> {
  const { call, url } = server;
  // Upload the diff, then make a revision from it.
  const diff = request.diff.trim() ? request.diff : "";
  if (!diff) {
    throw new Error("Enter the diff to make the revision from, such as {{input}}.");
  }

  const title = need(request.title, "a title");
  const repository = await repositoryPhid(request.repo, server);

  const uploaded = await call("differential.createrawdiff", {
    diff,
    ...(repository ? { repositoryPHID: repository } : {}),
  });
  const diffPHID = uploaded.phid;
  if (typeof diffPHID !== "string") {
    throw new Error("Phabricator didn't say which diff it made.");
  }

  const transactions = [
    { type: "update", value: diffPHID },
    { type: "title", value: title },
    ...(request.body.trim() ? [{ type: "summary", value: request.body }] : []),
    // Servers require a test plan unless differential.require-test-plan-field is off.
    ...(request.testPlan.trim() ? [{ type: "testPlan", value: request.testPlan }] : []),
    ...(repository ? [{ type: "repositoryPHID", value: repository }] : []),
  ];

  const result = await call("differential.revision.edit", { transactions }).catch((error: Error) => {
    if (!request.testPlan.trim() && /test plan/i.test(error.message)) {
      throw new Error(`${error.message} Fill in the node's Test plan: this server requires one.`);
    }

    throw error;
  });

  const id = (result.object as { id?: number } | undefined)?.id;

  return out(
    id
      ? { number: `D${id}`, url: url(`D${id}`), diff: uploaded.id }
      : { phid: (result.object as { phid?: string } | undefined)?.phid, diff: uploaded.id },
  );
}

async function listTasks({
  call,
  url,
}: Phabricator): Promise<string> {
  const tasks = found(
    await call("maniphest.search", {
      queryKey: "open",
      order: "newest",
      limit: 30,
    }),
  );
  return out(
    tasks.map((task) => {
      const fields = (task.fields ?? {}) as Record<string, unknown>;
      return {
        number: `T${task.id}`,
        title: fields.title ?? fields.name,
        url: url(`T${task.id}`),
        labels: [],
        status: status(fields),
      };
    }),
  );
}

/**
 * The revisions that go with a task: those attached to it ("Ref T12" in their summary), and those whose address is in
 * its comments, as Tributary writes them.
 */
async function linkedRevisions(
  task: {
    phid: unknown;
    comments: string;
  },
  {
    call,
    url,
  }: Phabricator,
): Promise<LinkedRequest[]> {
  const attached = found(
    await call("edge.search", {
      sourcePHIDs: [task.phid],
      types: ["task.revision"],
    }),
  ).map((edge) => edge.destinationPHID);
  const mentioned = task.comments
    .split(url("D"))
    .slice(1)
    .map((rest) => Number.parseInt(rest, 10))
    .filter(Number.isInteger);
  const constraints = [
    ...(attached.length ? [{ phids: attached }] : []),
    ...(mentioned.length ? [{ ids: [...new Set(mentioned)] }] : []),
  ];
  const linked = new Map<unknown, LinkedRequest>();
  const ended: Record<string, LinkedRequest["state"]> = { published: "merged", abandoned: "closed" };

  for (const constraint of constraints) {
    for (const revision of found(await call("differential.revision.search", { constraints: constraint }))) {
      const fields = (revision.fields ?? {}) as Record<string, unknown>;
      const number = `D${revision.id}`;

      linked.set(number, {
        number,
        title: fields.title,
        url: url(number),
        state: ended[String(status(fields))] ?? "open",
        draft: Boolean(fields.isDraft),
      });
    }
  }

  return [...linked.values()];
}

/** A task with its comments. Their authors are left out: Phabricator gives ids, not names. */
async function getTask(
  request: GitRequest,
  server: Phabricator,
): Promise<string> {
  const { call, url } = server;
  const name = objectName(request.number, "T", "the task (T12)");
  const [task] = found(await call("maniphest.search", { constraints: { ids: [Number(name.slice(1))] } }));
  if (!task) {
    throw new Error(`Phabricator has no task ${name}, or the token can't see it.`);
  }

  const fields = (task.fields ?? {}) as Record<string, unknown>;
  const events = found(
    await call("transaction.search", {
      objectIdentifier: name,
      limit: MAX_COMMENTS,
    }),
  );
  // The newest comes first, and an edited comment has its newest text first.
  const comments = events
    .filter((event) => event.type === "comment")
    .map((event) => text((event.comments as { content?: unknown }[] | undefined)?.[0]?.content))
    .reverse();

  return out({
    number: name,
    title: fields.title ?? fields.name,
    body: text(fields.description),
    url: url(name),
    state: status(fields),
    labels: [],
    comments: comments.map((body) => ({ body })),
    pullRequests: await linkedOrNull(() =>
      linkedRevisions(
        {
          phid: task.phid,
          comments: comments.join("\n"),
        },
        server,
      ),
    ),
  });
}

async function getRevision(
  request: GitRequest,
  {
    call,
    url,
  }: Phabricator,
): Promise<string> {
  const name = objectName(request.number, "D", "the revision (D34)");
  const [revision] = found(
    await call("differential.revision.search", { constraints: { ids: [Number(name.slice(1))] } }),
  );
  if (!revision) {
    throw new Error(`Phabricator has no revision ${name}, or the token can't see it.`);
  }

  const fields = (revision.fields ?? {}) as Record<string, unknown>;
  // The latest diff's id, for its raw text.
  const [diff] = fields.diffPHID
    ? found(await call("differential.diff.search", { constraints: { phids: [fields.diffPHID] } }))
    : [];
  const raw = diff ? await call("differential.getrawdiff", { diffID: diff.id }) : "";

  return out({
    number: name,
    title: fields.title,
    body: text(fields.summary),
    url: (fields.uri as string | undefined) ?? url(name),
    state: status(fields),
    diff: raw,
  });
}

async function createTask(
  request: GitRequest,
  {
    call,
    url,
  }: Phabricator,
): Promise<string> {
  const transactions = [
    { type: "title", value: need(request.title, "a title") },
    ...(request.body.trim() ? [{ type: "description", value: request.body }] : []),
  ];
  const result = await call("maniphest.edit", { transactions });
  const id = (result.object as { id?: number } | undefined)?.id;

  return out(id ? { number: `T${id}`, url: url(`T${id}`) } : { phid: (result.object as { phid?: string })?.phid });
}

async function comment(
  request: GitRequest,
  {
    call,
    url,
  }: Phabricator,
): Promise<string> {
  const name = objectName(request.number, null, "the task or revision (T12 or D34)");
  const method = name.startsWith("T") ? "maniphest.edit" : "differential.revision.edit";

  await call(method, {
    objectIdentifier: name,
    transactions: [{ type: "comment", value: need(request.body, "the comment") }],
  });

  return out({
    number: name,
    url: url(name),
  });
}

async function updateRevision(
  request: GitRequest,
  {
    call,
    url,
  }: Phabricator,
): Promise<string> {
  const name = objectName(request.number, "D", "the revision (D34)");
  if (request.targetBranch.trim()) {
    throw new Error("Phabricator revisions have no target branch to change.");
  }

  needSomeChange(request);
  const transactions = [
    ...(request.title.trim() ? [{ type: "title", value: request.title.trim() }] : []),
    ...(request.body.trim() ? [{ type: "summary", value: request.body }] : []),
    // Closing a revision without landing it is "abandon" in Phabricator; reopening is "reclaim".
    ...(request.state ? [{ type: request.state === "close" ? "abandon" : "reclaim", value: true }] : []),
  ];

  await call("differential.revision.edit", {
    objectIdentifier: name,
    transactions,
  });
  return out({
    number: name,
    url: url(name),
  });
}

async function run({
  request,
  send,
  token,
  base,
}: GitRun): Promise<string> {
  const server: Phabricator = {
    call: (
      method,
      params,
    ) =>
      conduit({
        send,
        token,
        method,
        params,
      }),
    url: (name) => `${base}/${name}`,
  };

  switch (request.action) {
    case "get-file":
      throw new Error("Reading a file isn't available for Phabricator.");
    case "comment-pr":
      throw new Error('On Phabricator, use "Comment on a task or revision" with the revision (D34).');
    case "merge-pr":
      throw new Error("Phabricator revisions are landed from a working copy (arc land), not through its API.");
    case "create-pr":
      return createRevision(request, server);
    case "list-issues":
      return listTasks(server);
    case "get-issue":
      return getTask(request, server);
    case "get-pr":
      return getRevision(request, server);
    case "create-issue":
      return createTask(request, server);
    case "comment":
      return comment(request, server);
    case "update-pr":
      return updateRevision(request, server);
    case "list-merged":
      return listLanded(request, server);
    case "get-run":
      throw new Error("Phabricator doesn't keep CI logs. Use the address of the run on the CI's own server.");
    case "create-release":
      throw new Error("Phabricator has no releases.");
  }
}

export const phabricator: GitProvider = {
  name: "Phabricator",
  defaultBaseUrl: "",
  accept: "application/json",
  // The token goes inside each call's parameters, not in a header.
  run,
};
