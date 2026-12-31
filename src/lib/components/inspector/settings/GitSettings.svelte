<script lang="ts">
  import SecretName from "#lib/components/controls/SecretName.svelte";
  import TextField from "#lib/components/controls/TextField.svelte";
  import TextareaField from "#lib/components/controls/TextareaField.svelte";
  import Choice from "#lib/components/controls/Choice.svelte";
  import CheckField from "#lib/components/inspector/CheckField.svelte";
  import PlaceholderHelp from "#lib/components/inspector/PlaceholderHelp.svelte";
  import { Label } from "#lib/components/ui/label/index.js";
  import type { GitConfig } from "#lib/common/types.ts";
  import { fieldId } from "#lib/components/inspector/fields.ts";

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
  };

  const API_URL_EXAMPLES: Record<Provider, string> = {
    github: "https://api.github.com",
    gitlab: "https://gitlab.com/api/v4",
    phabricator: "https://phabricator.example.com",
  };

  /** What a pull request is called on each provider. */
  const REQUEST: Record<Provider, string> = {
    github: "pull request",
    gitlab: "merge request",
    phabricator: "revision",
  };

  const phab = $derived(git.provider === "phabricator");
  const request = $derived(REQUEST[git.provider]);

  const actions = $derived.by(
    (): {
      value: Action;
      label: string;
    }[] =>
      phab
        ? [
            { value: "list-issues", label: "List open tasks" },
            { value: "get-pr", label: "Get a revision" },
            { value: "create-issue", label: "Create a task" },
            { value: "comment", label: "Comment on a task or revision" },
            { value: "create-pr", label: "Create a revision" },
            { value: "update-pr", label: "Update a revision" },
          ]
        : [
            { value: "get-file", label: "Read a file" },
            { value: "list-issues", label: "List open issues" },
            { value: "get-pr", label: `Get a ${request}` },
            { value: "create-issue", label: "Create an issue" },
            { value: "comment", label: "Comment on an issue" },
            { value: "comment-pr", label: `Comment on a ${request}` },
            { value: "create-pr", label: `Create a ${request}` },
            { value: "update-pr", label: `Update a ${request}` },
            { value: "merge-pr", label: `Merge a ${request}` },
          ],
  );

  /** The closest action Phabricator has to each one it lacks. */
  const PHABRICATOR_ACTION: Partial<Record<Action, Action>> = {
    "get-file": "list-issues",
    "comment-pr": "comment",
    "merge-pr": "get-pr",
  };

  function setProvider(provider: Provider) {
    const isDefaultToken = Object.values(DEFAULT_TOKENS).includes(git.tokenSecret);
    const phabAction = provider === "phabricator" ? PHABRICATOR_ACTION[git.action] : undefined;
    set({
      provider,
      ...(isDefaultToken ? { tokenSecret: DEFAULT_TOKENS[provider] } : {}),
      ...(phabAction ? { action: phabAction } : {}),
      // Only GitHub rebases while merging.
      ...(provider !== "github" && git.mergeMethod === "rebase" ? { mergeMethod: "merge" as const } : {}),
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
    ...(git.provider === "github" ? [{ value: "rebase" as const, label: "Rebase onto the target" }] : []),
  ]);

  const numberLabel = $derived.by(() => {
    if (git.action === "comment") return phab ? "Task or revision (T12 or D34)" : "Issue number";
    return phab ? "Revision (D34)" : `${request[0].toUpperCase()}${request.slice(1)} number`;
  });

  const numberExample = $derived.by(() => {
    if (!phab) return "42";
    return git.action === "comment" ? "T12" : "D34";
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
    { value: "close", label: phab ? "Abandon" : "Close" },
    { value: "reopen", label: phab ? "Reclaim (reopen)" : "Reopen" },
  ]);

  const writes = $derived(
    ["create-issue", "comment", "comment-pr", "create-pr", "update-pr", "merge-pr"].includes(git.action),
  );
  const commenting = $derived(git.action === "comment" || git.action === "comment-pr");
  const creating = $derived(git.action === "create-pr");
  const updating = $derived(git.action === "update-pr");
  const bodyLabel = $derived.by(() => {
    if (commenting) return "Comment";
    const name = phab && (creating || updating) ? "Summary" : "Description";
    return updating ? `New ${name.toLowerCase()}` : name;
  });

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
      ]}
      onchange={setProvider}
    />
  </div>
  <div class="field">
    <Label for={inputId("git-action")}>Action</Label>
    <Choice id={inputId("git-action")} value={git.action} options={actions} onchange={(v) => set({ action: v })} />
  </div>
</div>
{#if !phab}
  <TextField
    id={inputId("repo")}
    label={git.provider === "github" ? "Repository (owner/name)" : "Project (group/name)"}
    placeholder="octocat/hello-world"
    value={git.repo}
    onchange={(v) => set({ repo: v })}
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
      onchange={(v) => set({ path: v })}
    />
    <TextField
      id={inputId("ref")}
      label="Branch or tag"
      placeholder="default"
      fieldStyle="flex: 0 0 120px"
      value={git.ref}
      onchange={(v) => set({ ref: v })}
    />
  </div>
{/if}
{#if git.action === "get-pr" || commenting || updating || merging}
  <TextField
    id={inputId("number")}
    label={numberLabel}
    placeholder={`${numberExample} or {{input}}`}
    value={git.number}
    onchange={(v) => set({ number: v })}
  />
{/if}
{#if creating && phab}
  <TextareaField
    id={inputId("diff")}
    label="Diff"
    class="mono"
    rows={4}
    placeholder={"{{input}}, the output of git diff"}
    value={git.diff}
    onchange={(v) => set({ diff: v })}
  />
  <TextareaField
    id={inputId("test-plan")}
    label="Test plan"
    rows={2}
    placeholder="How the change was checked; most servers require one"
    value={git.testPlan}
    onchange={(v) => set({ testPlan: v })}
  />
  <TextField
    id={inputId("repo-phid")}
    label="Repository PHID (optional)"
    class="mono"
    placeholder="PHID-REPO-…"
    value={git.repo}
    onchange={(v) => set({ repo: v })}
  />
{/if}
{#if creating && !phab}
  <div class="row">
    <TextField
      id={inputId("source-branch")}
      label="Branch with the changes"
      class="mono"
      placeholder="fix-typo"
      value={git.sourceBranch}
      onchange={(v) => set({ sourceBranch: v })}
    />
    <TextField
      id={inputId("target-branch")}
      label="Merge into"
      class="mono"
      placeholder="default branch"
      value={git.targetBranch}
      onchange={(v) => set({ targetBranch: v })}
    />
  </div>
{/if}
{#if git.action === "create-issue" || creating || updating}
  <TextField
    id={inputId("title")}
    label={updating ? "New title" : "Title"}
    placeholder={updating ? "unchanged" : ""}
    value={git.title}
    onchange={(v) => set({ title: v })}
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
      placeholder={`${git.provider === "github" ? "GitHub" : "GitLab"}'s default`}
      value={git.title}
      onchange={(v) => set({ title: v })}
    />
  </div>
  <p class="hint">
    {#if git.provider === "gitlab"}
      Whether GitLab makes a merge commit, merges semi-linearly or fast-forwards is the project's setting.
    {/if}
    Put an <strong>Ask a person</strong> step before this one to approve each merge.
  </p>
{/if}
{#if git.action === "create-issue" || commenting || creating || updating}
  <TextareaField
    id={inputId("git-body")}
    label={bodyLabel}
    class="mono"
    rows={5}
    placeholder={updating ? "unchanged" : ""}
    value={git.body}
    onchange={(v) => set({ body: v })}
  />
{/if}
{#if creating && !phab}
  <CheckField
    id={inputId("draft")}
    label={`Open as a draft ${request}`}
    checked={git.draft}
    onchange={(draft) => set({ draft })}
  />
{/if}
{#if updating}
  <div class="row">
    {#if !phab}
      <TextField
        id={inputId("target-branch")}
        label="New target branch"
        class="mono"
        placeholder="unchanged"
        value={git.targetBranch}
        onchange={(v) => set({ targetBranch: v })}
      />
    {/if}
    <div class="field">
      <Label for={inputId("pr-state")}>State</Label>
      <Choice
        id={inputId("pr-state")}
        value={git.state || "keep"}
        options={stateOptions}
        onchange={(v) => set({ state: v === "keep" ? "" : v })}
      />
    </div>
  </div>
  <p class="hint">Fields left empty stay as they are.</p>
{/if}
<div class="row">
  <TextField
    id={inputId("token")}
    label="Token secret"
    class="mono"
    value={git.tokenSecret}
    onchange={(v) => set({ tokenSecret: v })}
  />
  <TextField
    id={inputId("base")}
    label={phab ? "Server URL" : "API URL (self-hosted)"}
    placeholder={API_URL_EXAMPLES[git.provider]}
    value={git.baseUrl}
    onchange={(v) => set({ baseUrl: v })}
  />
</div>
<p class="hint">
  The token comes from <SecretName name={git.tokenSecret} /> in <code>.env</code>.
  {#if phab}
    Use a Conduit API token (Settings → Conduit API Tokens on your server). Phorge, Phabricator's community fork, works
    too.
  {:else if writes}
    This action needs a token that may write to the repository.
  {:else}
    Public repositories can be read without one.
  {/if}
</p>
<PlaceholderHelp />
