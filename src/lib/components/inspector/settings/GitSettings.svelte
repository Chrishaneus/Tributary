<script lang="ts">
  import SecretName from "#lib/components/controls/SecretName.svelte";
  import TextField from "#lib/components/controls/TextField.svelte";
  import TextareaField from "#lib/components/controls/TextareaField.svelte";
  import Choice from "#lib/components/controls/Choice.svelte";
  import CheckField from "#lib/components/inspector/fields/CheckField.svelte";
  import PlaceholderHelp from "#lib/components/inspector/PlaceholderHelp.svelte";
  import { Label } from "#lib/components/ui/label/index.js";
  import type { GitConfig } from "#lib/common/types";
  import { fieldId } from "#lib/components/inspector/fields/fields.ts";

  /** Settings fields of Git nodes. */
  let {
    nodeId,
    config: git,
    set,
  }: {
    nodeId: string;
    config: GitConfig;
    set: (patch: Partial<GitConfig>) => void;
  } = $props();

  const inputId = (field: string) => fieldId(nodeId, field);

  type Provider = GitConfig["provider"];
  type Action = GitConfig["action"];

  const DEFAULT_TOKENS: Record<Provider, string> = {
    github: "GITHUB_TOKEN",
    gitlab: "GITLAB_TOKEN",
    phabricator: "PHABRICATOR_TOKEN",
    auto: "",
  };

  const API_URL_EXAMPLES: Record<Provider, string> = {
    github: "https://api.github.com",
    gitlab: "https://gitlab.com/api/v4",
    phabricator: "https://phabricator.example.com",
    auto: "",
  };

  /** What a pull request is called on each provider. */
  const REQUEST: Record<Provider, string> = {
    github: "pull request",
    gitlab: "merge request",
    phabricator: "revision",
    auto: "pull request",
  };

  const REPOSITORY_LABEL: Record<Provider, string> = {
    github: "Repository (owner/name)",
    gitlab: "Project (group/name)",
    phabricator: "",
    auto: "Address",
  };

  const phabricator = $derived(git.provider === "phabricator");
  const byAddress = $derived(git.provider === "auto");
  const request = $derived(REQUEST[git.provider]);

  const actions = $derived.by(
    (): {
      value: Action;
      label: string;
    }[] =>
      phabricator
        ? [
            { value: "list-issues", label: "List open tasks" },
            { value: "get-issue", label: "Get a task" },
            { value: "get-pr", label: "Get a revision" },
            { value: "create-issue", label: "Create a task" },
            { value: "comment", label: "Comment on a task or revision" },
            { value: "create-pr", label: "Create a revision" },
            { value: "update-pr", label: "Update a revision" },
            { value: "list-merged", label: "List landed revisions" },
          ]
        : [
            { value: "get-file", label: "Read a file" },
            { value: "list-issues", label: "List open issues" },
            { value: "get-issue", label: "Get an issue" },
            { value: "get-pr", label: `Get a ${request}` },
            { value: "create-issue", label: "Create an issue" },
            { value: "comment", label: "Comment on an issue" },
            { value: "comment-pr", label: `Comment on a ${request}` },
            { value: "create-pr", label: `Create a ${request}` },
            { value: "update-pr", label: `Update a ${request}` },
            { value: "merge-pr", label: `Merge a ${request}` },
            { value: "list-merged", label: `List merged ${request}s` },
            { value: "get-run", label: "Get a CI run" },
            { value: "create-release", label: "Create a release" },
          ],
  );

  /** The closest action Phabricator has to each one it lacks. */
  const PHABRICATOR_ACTION: Partial<Record<Action, Action>> = {
    "get-file": "list-issues",
    "comment-pr": "comment",
    "merge-pr": "get-pr",
    "get-run": "get-pr",
    "create-release": "list-merged",
  };

  function setProvider(provider: Provider) {
    const isDefaultToken = Object.values(DEFAULT_TOKENS).includes(git.tokenSecret);
    // The token goes by the server, so a name of one's own has no place then.
    const tokenSecret =
      provider === "auto" || isDefaultToken || !git.tokenSecret ? { tokenSecret: DEFAULT_TOKENS[provider] } : {};
    const phabricatorAction = provider === "phabricator" ? PHABRICATOR_ACTION[git.action] : undefined;

    set({
      provider,
      ...tokenSecret,
      // The address has the number; one left here unseen would go before it.
      ...(provider === "auto" ? { number: "", baseUrl: "" } : {}),
      ...(phabricatorAction ? { action: phabricatorAction } : {}),
      // Only GitHub rebases while merging.
      ...(provider !== "github" && provider !== "auto" && git.mergeMethod === "rebase"
        ? { mergeMethod: "merge" as const }
        : {}),
    });
  }

  const mergeMethods = $derived<
    {
      value: GitConfig["mergeMethod"];
      label: string;
    }[]
  >([
    { value: "merge", label: "Merge commit" },
    { value: "squash", label: "Squash into one commit" },
    ...(git.provider === "github" || byAddress ? [{ value: "rebase" as const, label: "Rebase onto the target" }] : []),
  ]);

  const numberLabel = $derived.by(() => {
    if (git.action === "get-issue") {
      return phabricator ? "Task (T12)" : "Issue number";
    }

    if (git.action === "get-run") {
      return git.provider === "gitlab" ? "Pipeline number" : "Run number";
    }

    if (git.action === "comment") {
      return phabricator ? "Task or revision (T12 or D34)" : "Issue number";
    }

    return phabricator ? "Revision (D34)" : `${request[0].toUpperCase()}${request.slice(1)} number`;
  });

  const numberExample = $derived.by(() => {
    if (!phabricator) {
      return "42";
    }

    return git.action === "comment" || git.action === "get-issue" ? "T12" : "D34";
  });

  // The Select can't hold an empty value, so "leave it" has a stand-in.
  type StateChoice = "keep" | "close" | "reopen";
  const stateOptions = $derived<
    {
      value: StateChoice;
      label: string;
    }[]
  >([
    { value: "keep", label: "Leave as it is" },
    { value: "close", label: phabricator ? "Abandon" : "Close" },
    { value: "reopen", label: phabricator ? "Reclaim (reopen)" : "Reopen" },
  ]);

  const writes = $derived(
    ["create-issue", "comment", "comment-pr", "create-pr", "update-pr", "merge-pr", "create-release"].includes(
      git.action,
    ),
  );
  const commenting = $derived(git.action === "comment" || git.action === "comment-pr");
  const creating = $derived(git.action === "create-pr");
  const updating = $derived(git.action === "update-pr");
  const bodyLabel = $derived.by(() => {
    if (commenting) {
      return "Comment";
    }

    const name = phabricator && (creating || updating) ? "Summary" : "Description";

    return updating ? `New ${name.toLowerCase()}` : name;
  });

  const releasing = $derived(git.action === "create-release");
  const merging = $derived(git.action === "merge-pr");
</script>

<div class="row">
  <div class="field" style="flex: 0 0 130px">
    <Label for={inputId("provider")}>Provider</Label>
    <Choice
      id={inputId("provider")}
      value={git.provider}
      options={[
        { value: "github", label: "GitHub" },
        { value: "gitlab", label: "GitLab" },
        { value: "phabricator", label: "Phabricator" },
        { value: "auto", label: "From the address" },
      ]}
      onchange={setProvider}
    />
  </div>
  <div class="field">
    <Label for={inputId("git-action")}>Action</Label>
    <Choice
      id={inputId("git-action")}
      value={git.action}
      options={actions}
      onchange={(value) => set({ action: value })}
    />
  </div>
</div>
{#if !phabricator}
  <TextField
    id={inputId("repo")}
    label={REPOSITORY_LABEL[git.provider]}
    placeholder={byAddress ? "https://git.example.com/group/name/issues/42" : "octocat/hello-world"}
    value={git.repo}
    onchange={(value) => set({ repo: value })}
  />
{/if}
{#if git.action === "get-file"}
  <div class="row">
    <TextField
      id={inputId("path")}
      label="File path"
      class="mono"
      placeholder="README.md"
      value={git.path}
      onchange={(value) => set({ path: value })}
    />
    <TextField
      id={inputId("ref")}
      label="Branch or tag"
      placeholder="default"
      fieldStyle="flex: 0 0 120px"
      value={git.ref}
      onchange={(value) => set({ ref: value })}
    />
  </div>
{/if}
{#if (git.action === "get-issue" || git.action === "get-pr" || git.action === "get-run" || commenting || updating || merging) && !byAddress}
  <TextField
    id={inputId("number")}
    label={numberLabel}
    placeholder={`${numberExample} or {{input}}`}
    value={git.number}
    onchange={(value) => set({ number: value })}
  />
{/if}
{#if git.action === "list-merged"}
  <TextField
    id={inputId("since")}
    label="Merged after"
    class="mono"
    placeholder="2027-01-31"
    value={git.since}
    onchange={(value) => set({ since: value })}
  />
{/if}
{#if releasing}
  <TextField
    id={inputId("tag")}
    label="Tag"
    class="mono"
    placeholder="v1.2.0"
    value={git.ref}
    onchange={(value) => set({ ref: value })}
  />
{/if}
{#if creating && (phabricator || byAddress)}
  {#if byAddress}
    <p class="hint">Phabricator makes a revision from the diff; GitHub and GitLab use the branches.</p>
  {/if}
  <TextareaField
    id={inputId("diff")}
    label="Diff"
    class="mono"
    rows={4}
    placeholder={"{{input}}, the output of git diff"}
    value={git.diff}
    onchange={(value) => set({ diff: value })}
  />
  <TextareaField
    id={inputId("test-plan")}
    label="Test plan"
    rows={2}
    placeholder="How the change was checked; most servers require one"
    value={git.testPlan}
    onchange={(value) => set({ testPlan: value })}
  />
{/if}
{#if phabricator && (creating || git.action === "list-merged")}
  <TextField
    id={inputId("repo-phid")}
    label="Repository (optional)"
    class="mono"
    placeholder="Short name, callsign or PHID-REPO-…"
    value={git.repo}
    onchange={(value) => set({ repo: value })}
  />
{/if}
{#if creating && !phabricator}
  <div class="row">
    <TextField
      id={inputId("source-branch")}
      label="Branch with the changes"
      class="mono"
      placeholder="fix-typo"
      value={git.sourceBranch}
      onchange={(value) => set({ sourceBranch: value })}
    />
    <TextField
      id={inputId("target-branch")}
      label="Merge into"
      class="mono"
      placeholder="default branch"
      value={git.targetBranch}
      onchange={(value) => set({ targetBranch: value })}
    />
  </div>
{/if}
{#if git.action === "create-issue" || creating || updating || releasing}
  <TextField
    id={inputId("title")}
    label={updating ? "New title" : "Title"}
    placeholder={updating ? "unchanged" : ""}
    value={git.title}
    onchange={(value) => set({ title: value })}
  />
{/if}
{#if merging}
  <div class="row">
    <div class="field">
      <Label for={inputId("merge-method")}>Merge method</Label>
      <Choice
        id={inputId("merge-method")}
        value={git.mergeMethod}
        options={mergeMethods}
        onchange={(mergeMethod) => set({ mergeMethod })}
      />
    </div>
    <TextField
      id={inputId("commit-title")}
      label="Commit message (optional)"
      placeholder="the server's default"
      value={git.title}
      onchange={(value) => set({ title: value })}
    />
  </div>
  <p class="hint">
    {#if git.provider === "gitlab"}
      Whether GitLab makes a merge commit, merges semi-linearly or fast-forwards is the project's setting.
    {/if}
    Put an <strong>Ask a person</strong> step before this one to approve each merge.
  </p>
{/if}
{#if git.action === "create-issue" || commenting || creating || updating || releasing}
  <TextareaField
    id={inputId("git-body")}
    label={bodyLabel}
    class="mono"
    rows={5}
    placeholder={updating ? "unchanged" : ""}
    value={git.body}
    onchange={(value) => set({ body: value })}
  />
{/if}
{#if (creating && !phabricator) || (releasing && git.provider !== "gitlab")}
  <CheckField
    id={inputId("draft")}
    label={releasing ? "Save as a draft" : `Open as a draft ${request}`}
    checked={git.draft}
    onchange={(draft) => set({ draft })}
  />
{/if}
{#if releasing && git.provider !== "github"}
  <p class="hint">GitLab has no draft releases: there it's published right away, for a tag that exists already.</p>
{/if}
{#if updating}
  <div class="row">
    {#if !phabricator}
      <TextField
        id={inputId("target-branch")}
        label="New target branch"
        class="mono"
        placeholder="unchanged"
        value={git.targetBranch}
        onchange={(value) => set({ targetBranch: value })}
      />
    {/if}
    <div class="field">
      <Label for={inputId("pr-state")}>State</Label>
      <Choice
        id={inputId("pr-state")}
        value={git.state || "keep"}
        options={stateOptions}
        onchange={(value) => set({ state: value === "keep" ? "" : value })}
      />
    </div>
  </div>
  <p class="hint">Fields left empty stay as they are.</p>
{/if}
{#if byAddress}
  <p class="hint">
    Works with github.com and gitlab.com, and with the servers in <code>GIT_SERVERS</code> in <code>.env</code>, which
    also says which token each one gets. Others are refused. <code>owner/name</code> alone is on the first of those servers,
    or else on github.com.
  </p>
{:else}
  <div class="row">
    <TextField
      id={inputId("token")}
      label="Token secret"
      class="mono"
      value={git.tokenSecret}
      onchange={(value) => set({ tokenSecret: value })}
    />
    <TextField
      id={inputId("base")}
      label={phabricator ? "Server URL" : "API URL (self-hosted)"}
      placeholder={API_URL_EXAMPLES[git.provider]}
      value={git.baseUrl}
      onchange={(value) => set({ baseUrl: value })}
    />
  </div>
  <p class="hint">
    The token comes from <SecretName name={git.tokenSecret} /> in <code>.env</code>.
    {#if phabricator}
      Use a Conduit API token (Settings → Conduit API Tokens on your server). Phorge, Phabricator's community fork,
      works too.
    {:else if writes}
      This action needs a token that may write to the repository.
    {:else}
      Public repositories can be read without one.
    {/if}
  </p>
{/if}
<PlaceholderHelp />
