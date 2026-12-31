<script lang="ts">
  import Choice from "#lib/components/controls/Choice.svelte";
  import CheckField from "#lib/components/inspector/CheckField.svelte";
  import PlaceholderHelp from "#lib/components/inspector/PlaceholderHelp.svelte";
  import { Input } from "#lib/components/ui/input/index.js";
  import { Label } from "#lib/components/ui/label/index.js";
  import { Textarea } from "#lib/components/ui/textarea/index.js";
  import type { GitConfig } from "#lib/common/types.ts";
  import { fieldId, inputValue as value } from "#lib/components/inspector/fields.ts";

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
  <div class="field">
    <Label for={inputId("repo")}>
      {git.provider === "github" ? "Repository (owner/name)" : "Project (group/name)"}
    </Label>
    <Input
      id={inputId("repo")}
      value={git.repo}
      oninput={(e) => set({ repo: value(e) })}
      placeholder="octocat/hello-world"
    />
  </div>
{/if}
{#if git.action === "get-file"}
  <div class="row">
    <div class="field">
      <Label for={inputId("path")}>File path</Label>
      <Input
        id={inputId("path")}
        class="mono"
        value={git.path}
        oninput={(e) => set({ path: value(e) })}
        placeholder="README.md"
      />
    </div>
    <div class="field" style="flex: 0 0 120px">
      <Label for={inputId("ref")}>Branch or tag</Label>
      <Input id={inputId("ref")} value={git.ref} oninput={(e) => set({ ref: value(e) })} placeholder="default" />
    </div>
  </div>
{/if}
{#if git.action === "get-pr" || commenting || updating || merging}
  <div class="field">
    <Label for={inputId("number")}>{numberLabel}</Label>
    <Input
      id={inputId("number")}
      value={git.number}
      oninput={(e) => set({ number: value(e) })}
      placeholder={`${numberExample} or {{input}}`}
    />
  </div>
{/if}
{#if creating && phab}
  <div class="field">
    <Label for={inputId("diff")}>Diff</Label>
    <Textarea
      id={inputId("diff")}
      class="mono"
      rows={4}
      value={git.diff}
      oninput={(e) => set({ diff: value(e) })}
      placeholder={"{{input}}, the output of git diff"}
    />
  </div>
  <div class="field">
    <Label for={inputId("test-plan")}>Test plan</Label>
    <Textarea
      id={inputId("test-plan")}
      rows={2}
      value={git.testPlan}
      oninput={(e) => set({ testPlan: value(e) })}
      placeholder="How the change was checked; most servers require one"
    />
  </div>
  <div class="field">
    <Label for={inputId("repo-phid")}>Repository PHID (optional)</Label>
    <Input
      id={inputId("repo-phid")}
      class="mono"
      value={git.repo}
      oninput={(e) => set({ repo: value(e) })}
      placeholder="PHID-REPO-…"
    />
  </div>
{/if}
{#if creating && !phab}
  <div class="row">
    <div class="field">
      <Label for={inputId("source-branch")}>Branch with the changes</Label>
      <Input
        id={inputId("source-branch")}
        class="mono"
        value={git.sourceBranch}
        oninput={(e) => set({ sourceBranch: value(e) })}
        placeholder="fix-typo"
      />
    </div>
    <div class="field">
      <Label for={inputId("target-branch")}>Merge into</Label>
      <Input
        id={inputId("target-branch")}
        class="mono"
        value={git.targetBranch}
        oninput={(e) => set({ targetBranch: value(e) })}
        placeholder="default branch"
      />
    </div>
  </div>
{/if}
{#if git.action === "create-issue" || creating || updating}
  <div class="field">
    <Label for={inputId("title")}>{updating ? "New title" : "Title"}</Label>
    <Input
      id={inputId("title")}
      value={git.title}
      oninput={(e) => set({ title: value(e) })}
      placeholder={updating ? "unchanged" : ""}
    />
  </div>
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
    <div class="field">
      <Label for={inputId("commit-title")}>Commit message (optional)</Label>
      <Input
        id={inputId("commit-title")}
        value={git.title}
        oninput={(e) => set({ title: value(e) })}
        placeholder={`${git.provider === "github" ? "GitHub" : "GitLab"}'s default`}
      />
    </div>
  </div>
  <p class="hint">
    {#if git.provider === "gitlab"}
      Whether GitLab makes a merge commit, merges semi-linearly or fast-forwards is the project's setting.
    {/if}
    Put an <strong>Ask a person</strong> step before this one to approve each merge.
  </p>
{/if}
{#if git.action === "create-issue" || commenting || creating || updating}
  <div class="field">
    <Label for={inputId("git-body")}>
      {bodyLabel}
    </Label>
    <Textarea
      id={inputId("git-body")}
      class="mono"
      rows={5}
      value={git.body}
      oninput={(e) => set({ body: value(e) })}
      placeholder={updating ? "unchanged" : ""}
    />
  </div>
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
      <div class="field">
        <Label for={inputId("target-branch")}>New target branch</Label>
        <Input
          id={inputId("target-branch")}
          class="mono"
          value={git.targetBranch}
          oninput={(e) => set({ targetBranch: value(e) })}
          placeholder="unchanged"
        />
      </div>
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
  <div class="field">
    <Label for={inputId("token")}>Token secret</Label>
    <Input id={inputId("token")} class="mono" value={git.tokenSecret} oninput={(e) => set({ tokenSecret: value(e) })} />
  </div>
  <div class="field">
    <Label for={inputId("base")}>{phab ? "Server URL" : "API URL (self-hosted)"}</Label>
    <Input
      id={inputId("base")}
      value={git.baseUrl}
      oninput={(e) => set({ baseUrl: value(e) })}
      placeholder={API_URL_EXAMPLES[git.provider]}
    />
  </div>
</div>
<p class="hint">
  The token comes from <code>SECRET_{git.tokenSecret || "NAME"}</code> in <code>.env</code>.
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
