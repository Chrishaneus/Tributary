<script lang="ts">
  import TextField from "#lib/components/controls/TextField.svelte";
  import TextareaField from "#lib/components/controls/TextareaField.svelte";
  import NumberField from "#lib/components/controls/NumberField.svelte";
  import Choice from "#lib/components/controls/Choice.svelte";
  import AccountField from "#lib/components/inspector/fields/AccountField.svelte";
  import AttachmentField from "#lib/components/inspector/fields/AttachmentField.svelte";
  import { fieldId } from "#lib/components/inspector/fields/fields.ts";
  import PlaceholderHelp from "#lib/components/inspector/PlaceholderHelp.svelte";
  import { Label } from "#lib/components/ui/label/index.js";
  import type { RedditConfig } from "#lib/common/types";

  /** Settings fields of Reddit nodes. */
  let {
    nodeId,
    config,
    set,
  }: {
    nodeId: string;
    config: RedditConfig;
    set: (patch: Partial<RedditConfig>) => void;
  } = $props();

  const inputId = (field: string) => fieldId(nodeId, field);
</script>

<AccountField
  id={inputId("account")}
  provider="reddit"
  value={config.account}
  onchange={(account) => set({ account })}
/>
<div class="field">
  <Label for={inputId("reddit-action")}>Action</Label>
  <Choice
    id={inputId("reddit-action")}
    value={config.action}
    options={[
      { value: "post", label: "Submit a post" },
      { value: "comment", label: "Comment on a post or comment" },
      { value: "new", label: "Read a subreddit's new posts" },
      { value: "comments", label: "Read a post's comments" },
    ]}
    onchange={(value) => set({ action: value })}
  />
</div>
{#if config.action === "post" || config.action === "new"}
  <TextField
    id={inputId("reddit-sub")}
    label="Subreddit"
    class="mono"
    placeholder="webdev"
    value={config.subreddit}
    onchange={(value) => set({ subreddit: value })}
  />
{/if}
{#if config.action === "post"}
  <div class="field">
    <Label for={inputId("reddit-kind")}>Kind</Label>
    <Choice
      id={inputId("reddit-kind")}
      value={config.kind}
      options={[
        { value: "self", label: "Text post" },
        { value: "link", label: "Link post" },
        { value: "image", label: "Picture post" },
      ]}
      onchange={(value) => set({ kind: value })}
    />
  </div>
  <TextField
    id={inputId("reddit-title")}
    label="Title"
    value={config.title}
    onchange={(value) => set({ title: value })}
  />
  {#if config.kind === "link"}
    <TextField
      id={inputId("reddit-url")}
      label="Link"
      class="mono"
      value={config.url}
      onchange={(value) => set({ url: value })}
    />
  {:else if config.kind === "image"}
    <AttachmentField
      id={inputId("reddit-file")}
      label="Picture"
      value={config.file}
      onchange={(file) => set({ file })}
    />
    <p class="hint">
      A picture is a path in the files folder, or an <code>https://</code> address. Reddit makes the post a little later,
      so the output has no id for it.
    </p>
  {/if}
{/if}
{#if config.action === "comment" || config.action === "comments"}
  <TextField
    id={inputId("reddit-thing")}
    label={config.action === "comment"
      ? "Reply to (t3_… for a post, t1_… for a comment)"
      : "Post (t3_…, or its address)"}
    class="mono"
    value={config.thingId}
    onchange={(value) => set({ thingId: value })}
  />
{/if}
{#if (config.action === "post" && config.kind === "self") || config.action === "comment"}
  <TextareaField
    id={inputId("reddit-text")}
    label="Text (Markdown)"
    rows={5}
    value={config.text}
    onchange={(value) => set({ text: value })}
  />
{/if}
{#if config.action === "new" || config.action === "comments"}
  <NumberField
    id={inputId("reddit-limit")}
    label="How many"
    min="1"
    max="100"
    value={config.limit}
    onchange={(value) => set({ limit: value })}
  />
{/if}
{#if config.action === "comments"}
  <p class="hint">
    Outputs a JSON list of the top-level comments (full name, text, author, address, time and how many replies), newest
    first.
  </p>
{:else if config.action === "new"}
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
