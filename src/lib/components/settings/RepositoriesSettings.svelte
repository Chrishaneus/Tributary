<script lang="ts">
  import SettingsSection from "#lib/components/settings/SettingsSection.svelte";
  import { searchSection } from "#lib/client/settings-search.ts";
  import Choice from "#lib/components/controls/Choice.svelte";
  import { Label } from "#lib/components/ui/label/index.js";
  import SecretField from "#lib/components/controls/SecretField.svelte";
  import NumberField from "#lib/components/controls/NumberField.svelte";
  import TextareaField from "#lib/components/controls/TextareaField.svelte";
  import TextField from "#lib/components/controls/TextField.svelte";
  import { Button } from "#lib/components/ui/button/index.js";
  import { settingsSearch } from "#lib/client/state";
  import { api } from "#lib/client/api/endpoints.ts";
  import { MAX_COMMAND_MINUTES } from "#lib/common/constants";
  import { linesOf } from "#lib/common/lists.ts";
  import { repositoryProblems } from "#lib/common/repositories/checks.ts";
  import type { RepositorySettings, SuggestedCommands } from "#lib/common/types";

  /** The repositories Local repository nodes may work on: list, add, change, check and remove them. */

  const NEW: RepositorySettings = {
    name: "",
    remote: "",
    folder: "",
    defaultBranch: "",
    tokenSecret: "",
    setupCommands: [],
    testCommands: [],
    updateCommands: [],
    image: "",
    testNetwork: false,
    timeoutMinutes: 20,
  };

  let repositories = $state.raw<RepositorySettings[]>([]);
  let file = $state("");
  let canEdit = $state(false);
  let error = $state("");

  /** The repository being added or changed, and the name it had (empty when adding). */
  let draft = $state<RepositorySettings | null>(null);
  let editing = $state("");
  let setupText = $state("");
  let testText = $state("");
  let updateText = $state("");

  let isChecking = $state(false);
  let result = $state<{
    ok: boolean;
    text: string;
  } | null>(null);
  let suggested = $state.raw<SuggestedCommands | null>(null);

  api.listRepositories().then(
    (answer) => {
      ({ repositories, file, canEdit } = answer);
      error = answer.error ?? "";
    },
    (failure: Error) => (error = failure.message),
  );

  const finished = $derived(
    draft && {
      ...draft,
      setupCommands: linesOf(setupText),
      testCommands: linesOf(testText),
      updateCommands: linesOf(updateText),
    },
  );
  const others = $derived(repositories.filter((repository) => repository.name !== editing));
  const problems = $derived(finished ? repositoryProblems(finished, others) : []);

  /** What the search on the page shows here. A form that's open stays. */
  const shown = $derived.by(() => {
    const result = searchSection({
      query: settingsSearch.query,
      title: "Repositories",
      keywords: "git code clone container Docker image folder branch setup test update commands worktree",
      entries: repositories,
      textOf: ({
        name,
        folder,
        remote,
        setupCommands,
        testCommands,
        updateCommands,
      }) => [name, folder, remote, ...setupCommands, ...testCommands, ...updateCommands].join(" "),
    });

    return { ...result, found: result.found || Boolean(draft) };
  });

  function open(repository: RepositorySettings | null) {
    draft = { ...(repository ?? NEW) };
    editing = repository?.name ?? "";
    setupText = draft.setupCommands.join("\n");
    testText = draft.testCommands.join("\n");
    updateText = draft.updateCommands.join("\n");
    result = null;
    suggested = null;
  }

  async function save(next: RepositorySettings[]): Promise<boolean> {
    error = "";
    try {
      ({ repositories } = await api.saveRepositories(next));
      return true;
    } catch (failure) {
      error = (failure as Error).message;
      return false;
    }
  }

  async function saveDraft() {
    if (
      finished &&
      !problems.length &&
      (await save([...others, finished]))
    ) {
      draft = null;
    }
  }

  async function remove({ name }: RepositorySettings) {
    if (confirm(`Remove ${name}? Nodes that use it will fail. Its files stay where they are.`)) {
      await save(repositories.filter((repository) => repository.name !== name));
    }
  }

  async function check() {
    if (!finished) {
      return;
    }

    isChecking = true;
    result = null;
    suggested = null;
    try {
      const answer = await api.checkRepository(finished);
      const kinds = ["setupCommands", "testCommands", "updateCommands"] as const;
      const isNew = kinds.some((kind) => answer.suggested[kind].length > 0 && !finished?.[kind].length);

      result = { ok: true, text: answer.message };
      suggested = isNew ? answer.suggested : null;
    } catch (failure) {
      result = { ok: false, text: (failure as Error).message };
    } finally {
      isChecking = false;
    }
  }

  /** Fills in the suggested commands where there are none yet. */
  function useSuggested() {
    if (suggested) {
      setupText ||= suggested.setupCommands.join("\n");
      testText ||= suggested.testCommands.join("\n");
      updateText ||= suggested.updateCommands.join("\n");
      suggested = null;
    }
  }
</script>

<SettingsSection id="repositories" found={shown.found}>
  <div class="settings-section-head">
    <div>
      <h2 id="repositories-title">Repositories</h2>
      <p class="hint">
        The code that Local repository nodes, and Agents given one, may work on, and the only commands they may run.
        Without a container image, commands run as you on this machine, on code that a model may have written, so use
        repositories and tasks you trust.
        {#if file}Kept in <code>{file}</code>.{/if}
      </p>
    </div>
    {#if !draft && canEdit}
      <Button onclick={() => open(null)}>Add a repository</Button>
    {/if}
  </div>
  {#if error}<p class="error-text" role="alert">{error}</p>{/if}

  {#if repositories.length}
    <ul class="provider-list repositories">
      {#each repositories as repository (repository.name)}
        <li hidden={!shown.entries.includes(repository)}>
          <div class="mcp-server-row">
            <div class="mcp-server-about">
              <div class="mcp-server-name"><span class="mcp-server-title">{repository.name}</span></div>
              <p class="hint">{[repository.folder, repository.remote].filter(Boolean).join(" · ")}</p>
              <p class="hint">
                {#if repository.testCommands.length}
                  Tests: <code>{repository.testCommands.join(", ")}</code>
                {:else}
                  No test commands
                {/if}
                · {repository.image ? `in a container of ${repository.image}` : "on this machine"}
              </p>
            </div>
            {#if canEdit}
              <div class="mcp-server-actions">
                <Button
                  variant="outline"
                  size="sm"
                  onclick={() => open(repository)}
                  aria-label={`Edit ${repository.name}`}
                >
                  Edit
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onclick={() => remove(repository)}
                  aria-label={`Remove ${repository.name}`}
                >
                  Remove
                </Button>
              </div>
            {/if}
          </div>
        </li>
      {/each}
    </ul>
  {:else if !draft}
    <p class="hint">None yet.</p>
  {/if}

  {#if draft}
    <form
      class="mcp-server-form"
      onsubmit={(event) => (event.preventDefault(), saveDraft())}
      aria-label="Repository settings"
    >
      <h3>{editing ? `Change ${editing}` : "Add a repository"}</h3>
      <TextField id="repository-name" label="Name" class="mono" placeholder="shop" bind:value={draft.name} />
      <TextField
        id="repository-folder"
        label="Folder on this machine (optional)"
        class="mono"
        placeholder="/home/me/code/shop"
        bind:value={draft.folder}
      />
      <TextField
        id="repository-remote"
        label={draft.folder ? "Address (optional)" : "Address"}
        class="mono"
        placeholder="https://github.com/owner/name.git"
        bind:value={draft.remote}
      />
      <p class="hint">
        With a folder, changes are made in separate worktrees of it, and its "origin" is used unless there's an address.
        Without one, the app keeps a clone of its own.
      </p>
      <div class="row">
        <SecretField
          id="repository-token"
          label="Token secret (optional)"
          placeholder="GITHUB_TOKEN"
          bind:value={draft.tokenSecret}
        />
        <TextField
          id="repository-default-branch"
          label="Default branch (optional)"
          class="mono"
          placeholder="asks the remote"
          bind:value={draft.defaultBranch}
        />
      </div>
      <p class="hint">
        A token is for <code>https://</code> addresses. Without one, git signs in as it does for you: an SSH key, or its saved
        login.
      </p>
      <TextareaField
        id="repository-setup"
        label="Setup commands, one per line (optional)"
        class="mono"
        rows={2}
        placeholder="npm ci"
        bind:value={setupText}
      />
      <TextareaField
        id="repository-test"
        label="Test commands, one per line"
        class="mono"
        rows={2}
        placeholder="npm test"
        bind:value={testText}
      />
      <TextareaField
        id="repository-update"
        label="Update commands, one per line (optional)"
        class="mono"
        rows={2}
        placeholder="npm install --ignore-scripts"
        bind:value={updateText}
      />
      <p class="hint">
        An Agent that may run tests can run these after changing dependencies, to install them and refresh the lock
        file.
      </p>
      <div class="row">
        <TextField
          id="repository-image"
          label="Container image (optional)"
          class="mono"
          placeholder="node:24"
          bind:value={draft.image}
        />
        {#if draft.image}
          <div class="field">
            <Label for="repository-network">Network while testing</Label>
            <Choice
              id="repository-network"
              value={draft.testNetwork ? "on" : "off"}
              options={[
                { value: "off", label: "None" },
                { value: "on", label: "Allowed" },
              ]}
              onchange={(value) => draft && (draft.testNetwork = value === "on")}
            />
          </div>
        {/if}
      </div>
      <p class="hint">
        With an image that has the tools the commands need, they run in a Docker container that gets the worktree and
        nothing else of this machine. Setup and update commands can use the network, to download dependencies.
      </p>
      <NumberField
        id="repository-timeout"
        label="Minutes each command may take"
        min="1"
        max={MAX_COMMAND_MINUTES}
        value={draft.timeoutMinutes}
        onchange={(value) => draft && (draft.timeoutMinutes = value)}
      />
      {#if problems.length}
        <ul class="issues">
          {#each problems as problem (problem)}<li class="error">{problem}</li>{/each}
        </ul>
      {/if}
      {#if result}<p class={result.ok ? "hint" : "error-text"} role="status">{result.text}</p>{/if}
      {#if suggested}
        <p class="hint">
          From its files: {[...suggested.setupCommands, ...suggested.testCommands, ...suggested.updateCommands].join(
            ", ",
          )}.
          <Button type="button" variant="outline" size="sm" onclick={useSuggested}>Use these commands</Button>
        </p>
      {/if}
      <div class="mcp-form-actions">
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={isChecking || (!draft.folder && !draft.remote)}
          onclick={check}
        >
          {isChecking ? "Checking…" : "Check"}
        </Button>
        <Button type="button" variant="outline" size="sm" onclick={() => (draft = null)}>Cancel</Button>
        <Button type="submit" size="sm" disabled={problems.length > 0}>Save</Button>
      </div>
    </form>
  {/if}
</SettingsSection>
