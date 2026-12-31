<script lang="ts">
  import TextField from "#lib/components/controls/TextField.svelte";
  import TextareaField from "#lib/components/controls/TextareaField.svelte";
  import NumberField from "#lib/components/controls/NumberField.svelte";
  import Choice from "#lib/components/controls/Choice.svelte";
  import AccountField from "#lib/components/inspector/AccountField.svelte";
  import { fieldId } from "#lib/components/inspector/fields.ts";
  import PlaceholderHelp from "#lib/components/inspector/PlaceholderHelp.svelte";
  import { Label } from "#lib/components/ui/label/index.js";
  import type { RedditConfig } from "#lib/common/types.ts";

  /** Settings fields of Reddit nodes. */
  let {
    nodeId,
    config: r,
    set,
  }: {
    nodeId: string;
    config: RedditConfig;
    set: (patch: Partial<RedditConfig>) => void;
  } = $props();

  const inputId = (field: string) => fieldId(nodeId, field);
</script>

<AccountField id={inputId("account")} provider="reddit" value={r.account} onchange={(account) => set({ account })} />
<div class="field">
  <Label for={inputId("reddit-action")}>Action</Label>
  <Choice
    id={inputId("reddit-action")}
    value={r.action}
    options={[
      { value: "post", label: "Submit a post" },
      { value: "comment", label: "Comment on a post or comment" },
      { value: "new", label: "Read a subreddit's new posts" },
    ]}
    onchange={(v) => set({ action: v })}
  />
</div>
{#if r.action !== "comment"}
  <TextField
    id={inputId("reddit-sub")}
    label="Subreddit"
    class="mono"
    placeholder="webdev"
    value={r.subreddit}
    onchange={(v) => set({ subreddit: v })}
  />
{/if}
{#if r.action === "post"}
  <div class="field">
    <Label for={inputId("reddit-kind")}>Kind</Label>
    <Choice
      id={inputId("reddit-kind")}
      value={r.kind}
      options={[
        { value: "self", label: "Text post" },
        { value: "link", label: "Link post" },
      ]}
      onchange={(v) => set({ kind: v })}
    />
  </div>
  <TextField id={inputId("reddit-title")} label="Title" value={r.title} onchange={(v) => set({ title: v })} />
  {#if r.kind === "link"}
    <TextField id={inputId("reddit-url")} label="Link" class="mono" value={r.url} onchange={(v) => set({ url: v })} />
  {/if}
{/if}
{#if r.action === "comment"}
  <TextField
    id={inputId("reddit-thing")}
    label="Reply to (t3_… for a post, t1_… for a comment)"
    class="mono"
    value={r.thingId}
    onchange={(v) => set({ thingId: v })}
  />
{/if}
{#if (r.action === "post" && r.kind === "self") || r.action === "comment"}
  <TextareaField
    id={inputId("reddit-text")}
    label="Text (Markdown)"
    rows={5}
    value={r.text}
    onchange={(v) => set({ text: v })}
  />
{/if}
{#if r.action === "new"}
  <NumberField
    id={inputId("reddit-limit")}
    label="How many"
    min="1"
    max="100"
    value={r.limit}
    onchange={(v) => set({ limit: v })}
  />
  <p class="hint">
    Outputs a JSON list of posts (full name, title, author, text, address and time), newest first; use
    <strong>Run once per item</strong> on the next node to handle each one.
  </p>
{:else}
  <p class="hint">
    Posts publicly as the account straight away; check each subreddit's rules on posting from apps. Outputs the new
    post's or comment's full name and address.
  </p>
{/if}
<PlaceholderHelp />
