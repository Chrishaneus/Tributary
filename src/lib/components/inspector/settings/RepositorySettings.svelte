<script lang="ts">
  import Choice from "#lib/components/controls/Choice.svelte";
  import TextareaField from "#lib/components/controls/TextareaField.svelte";
  import TextField from "#lib/components/controls/TextField.svelte";
  import { fieldId } from "#lib/components/inspector/fields/fields.ts";
  import CheckField from "#lib/components/inspector/fields/CheckField.svelte";
  import PlaceholderHelp from "#lib/components/inspector/PlaceholderHelp.svelte";
  import { Label } from "#lib/components/ui/label/index.js";
  import { api } from "#lib/client/api/endpoints.ts";
  import type { RepositoryConfig } from "#lib/common/types";

  /** Settings fields of Local repository nodes. */
  let {
    nodeId,
    config: repository,
    set,
  }: {
    nodeId: string;
    config: RepositoryConfig;
    set: (patch: Partial<RepositoryConfig>) => void;
  } = $props();

  const inputId = (field: string) => fieldId(nodeId, field);

  const ACTIONS: {
    value: RepositoryConfig["action"];
    label: string;
    hint: string;
  }[] = [
    {
      value: "list",
      label: "List the repositories",
      hint: "Outputs the repositories under Settings › Repositories as a JSON list, for a model or a later step to choose from.",
    },
    {
      value: "prepare",
      label: "Prepare a branch",
      hint: "Makes a separate working copy (a git worktree) with a new branch, and runs the repository's setup commands in it. Your own copy's files and uncommitted changes aren't touched, or included. Without a branch name it's a copy to read: nothing is set up, and it can't be committed.",
    },
    {
      value: "test",
      label: "Run the tests",
      hint: "Runs the repository's test commands. Failed tests don't fail the node: the output says passed true or false, with the end of each command's output.",
    },
    {
      value: "diff",
      label: "Get the changes",
      hint: "Outputs everything that changed since the branch was made, as a diff.",
    },
    {
      value: "commit",
      label: "Commit",
      hint: "Commits everything that changed. Git hooks don't run, and commits aren't signed.",
    },
    {
      value: "push",
      label: "Push the branch",
      hint: "Pushes the new branch: never the default branch, by force, or over someone else's. Put an Approval before it, and a Git node after it to open the pull request.",
    },
    {
      value: "remove",
      label: "Remove the worktree",
      hint: "Deletes the working copy. Its branch is kept only if it has commits that weren't pushed.",
    },
  ];

  const action = $derived(ACTIONS.find((entry) => entry.value === repository.action)!);

  let names = $state<string[] | null>(null);
  let listError = $state("");

  api.listRepositories().then(
    ({ repositories, error = "" }) => {
      names = repositories.map((entry) => entry.name);
      listError = error;
    },
    (error: Error) => (listError = error.message),
  );
</script>

<div class="field">
  <Label for={inputId("repository-action")}>Action</Label>
  <Choice
    id={inputId("repository-action")}
    value={repository.action}
    options={ACTIONS}
    onchange={(value) => set({ action: value })}
  />
</div>
<p class="hint">{action.hint}</p>

{#if repository.action === "prepare"}
  <TextField
    id={inputId("repository-name")}
    label="Repository"
    class="mono"
    placeholder="shop"
    value={repository.repository}
    onchange={(value) => set({ repository: value })}
  />
  {#if listError}
    <p class="error-text" role="alert">{listError}</p>
  {:else if names}
    <p class="hint">
      {#if names.length}
        Set up: {names.join(", ")}. An address or <code>owner/name</code> of one of them works too.
      {:else}
        None is set up yet: add one under <strong>Settings › Repositories</strong>.
      {/if}
    </p>
  {/if}
  <div class="row">
    <TextField
      id={inputId("repository-branch")}
      label="New branch (empty to only read)"
      class="mono"
      placeholder="fix/rounding"
      value={repository.branch}
      onchange={(value) => set({ branch: value })}
    />
    <TextField
      id={inputId("repository-base")}
      label="Start from (optional)"
      class="mono"
      placeholder="default branch"
      value={repository.base}
      onchange={(value) => set({ base: value })}
    />
  </div>
{:else if repository.action !== "list"}
  <TextField
    id={inputId("repository-workspace")}
    label="Worktree"
    class="mono"
    value={repository.workspace}
    onchange={(value) => set({ workspace: value })}
  />
  <p class="hint">
    The output of the node that prepared it: <code>{"{{input}}"}</code> when that's connected here, otherwise
    <code>{"{{node.<id>}}"}</code>.
  </p>
{/if}
{#if repository.action === "commit"}
  <TextareaField
    id={inputId("repository-message")}
    label="Commit message"
    rows={3}
    value={repository.message}
    onchange={(value) => set({ message: value })}
  />
{/if}
{#if repository.action === "push"}
  <CheckField
    id={inputId("skip-phabricator")}
    label="Skip repositories on Phabricator"
    checked={repository.skipPhabricator}
    onchange={(skipPhabricator) => set({ skipPhabricator })}
  />
  <p class="hint">A Git node sends Phabricator the diff itself, so the branch stays on this machine.</p>
{/if}
<PlaceholderHelp />
