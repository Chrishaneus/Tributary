<script lang="ts">
  import Choice from "#lib/components/controls/Choice.svelte";
  import AccountField from "#lib/components/inspector/AccountField.svelte";
  import { fieldId, inputValue as value } from "#lib/components/inspector/fields.ts";
  import PlaceholderHelp from "#lib/components/inspector/PlaceholderHelp.svelte";
  import { Input } from "#lib/components/ui/input/index.js";
  import { Label } from "#lib/components/ui/label/index.js";
  import { Textarea } from "#lib/components/ui/textarea/index.js";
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
  <div class="field">
    <Label for={inputId("reddit-sub")}>Subreddit</Label>
    <Input
      id={inputId("reddit-sub")}
      class="mono"
      value={r.subreddit}
      oninput={(e) => set({ subreddit: value(e) })}
      placeholder="webdev"
    />
  </div>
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
  <div class="field">
    <Label for={inputId("reddit-title")}>Title</Label>
    <Input id={inputId("reddit-title")} value={r.title} oninput={(e) => set({ title: value(e) })} />
  </div>
  {#if r.kind === "link"}
    <div class="field">
      <Label for={inputId("reddit-url")}>Link</Label>
      <Input id={inputId("reddit-url")} class="mono" value={r.url} oninput={(e) => set({ url: value(e) })} />
    </div>
  {/if}
{/if}
{#if r.action === "comment"}
  <div class="field">
    <Label for={inputId("reddit-thing")}>Reply to (t3_… for a post, t1_… for a comment)</Label>
    <Input id={inputId("reddit-thing")} class="mono" value={r.thingId} oninput={(e) => set({ thingId: value(e) })} />
  </div>
{/if}
{#if (r.action === "post" && r.kind === "self") || r.action === "comment"}
  <div class="field">
    <Label for={inputId("reddit-text")}>Text (Markdown)</Label>
    <Textarea id={inputId("reddit-text")} rows={5} value={r.text} oninput={(e) => set({ text: value(e) })} />
  </div>
{/if}
{#if r.action === "new"}
  <div class="field">
    <Label for={inputId("reddit-limit")}>How many</Label>
    <Input
      id={inputId("reddit-limit")}
      type="number"
      min="1"
      max="100"
      value={r.limit}
      oninput={(e) => set({ limit: Number(value(e)) })}
    />
  </div>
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
