<script lang="ts">
  import Choice from "#lib/components/controls/Choice.svelte";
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
  }: { nodeId: string; config: GitConfig; set: (patch: Partial<GitConfig>) => void } = $props();

  const fid = (field: string) => fieldId(nodeId, field);
</script>

<div class="row">
  <div class="field" style="flex: 0 0 120px">
    <Label for={fid("provider")}>Provider</Label>
    <Choice
      id={fid("provider")}
      value={git.provider}
      options={[
        { value: "github", label: "GitHub" },
        { value: "gitlab", label: "GitLab" },
      ]}
      onchange={(v) =>
        set({
          provider: v,
          ...(git.tokenSecret === "GITHUB_TOKEN" || git.tokenSecret === "GITLAB_TOKEN"
            ? { tokenSecret: v === "github" ? "GITHUB_TOKEN" : "GITLAB_TOKEN" }
            : {}),
        })}
    />
  </div>
  <div class="field">
    <Label for={fid("git-action")}>Action</Label>
    <Choice
      id={fid("git-action")}
      value={git.action}
      options={[
        { value: "get-file", label: "Read a file" },
        { value: "list-issues", label: "List open issues" },
        { value: "get-pr", label: git.provider === "github" ? "Get a pull request" : "Get a merge request" },
        { value: "create-issue", label: "Create an issue" },
        { value: "comment", label: "Comment on an issue" },
      ]}
      onchange={(v) => set({ action: v })}
    />
  </div>
</div>
<div class="field">
  <Label for={fid("repo")}>{git.provider === "github" ? "Repository (owner/name)" : "Project (group/name)"}</Label>
  <Input id={fid("repo")} value={git.repo} oninput={(e) => set({ repo: value(e) })} placeholder="octocat/hello-world" />
</div>
{#if git.action === "get-file"}
  <div class="row">
    <div class="field">
      <Label for={fid("path")}>File path</Label>
      <Input
        id={fid("path")}
        class="mono"
        value={git.path}
        oninput={(e) => set({ path: value(e) })}
        placeholder="README.md"
      />
    </div>
    <div class="field" style="flex: 0 0 120px">
      <Label for={fid("ref")}>Branch or tag</Label>
      <Input id={fid("ref")} value={git.ref} oninput={(e) => set({ ref: value(e) })} placeholder="default" />
    </div>
  </div>
{/if}
{#if git.action === "get-pr" || git.action === "comment"}
  <div class="field">
    <Label for={fid("number")}>
      {git.action === "get-pr"
        ? git.provider === "github"
          ? "Pull request number"
          : "Merge request number"
        : "Issue number"}
    </Label>
    <Input
      id={fid("number")}
      value={git.number}
      oninput={(e) => set({ number: value(e) })}
      placeholder={"42 or {{input}}"}
    />
  </div>
{/if}
{#if git.action === "create-issue"}
  <div class="field">
    <Label for={fid("title")}>Title</Label>
    <Input id={fid("title")} value={git.title} oninput={(e) => set({ title: value(e) })} />
  </div>
{/if}
{#if git.action === "create-issue" || git.action === "comment"}
  <div class="field">
    <Label for={fid("git-body")}>{git.action === "comment" ? "Comment" : "Description"}</Label>
    <Textarea id={fid("git-body")} class="mono" rows={5} value={git.body} oninput={(e) => set({ body: value(e) })} />
  </div>
{/if}
<div class="row">
  <div class="field">
    <Label for={fid("token")}>Token secret</Label>
    <Input id={fid("token")} class="mono" value={git.tokenSecret} oninput={(e) => set({ tokenSecret: value(e) })} />
  </div>
  <div class="field">
    <Label for={fid("base")}>API URL (self-hosted)</Label>
    <Input
      id={fid("base")}
      value={git.baseUrl}
      oninput={(e) => set({ baseUrl: value(e) })}
      placeholder={git.provider === "github" ? "https://api.github.com" : "https://gitlab.com/api/v4"}
    />
  </div>
</div>
<p class="hint">
  The token comes from <code>SECRET_{git.tokenSecret || "NAME"}</code> in <code>.env</code>. Public repositories can be
  read without one. Creating issues and comments needs a token that may write to the repository.
</p>
<PlaceholderHelp />
