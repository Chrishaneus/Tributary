<script lang="ts">
  import Choice from "#lib/components/controls/Choice.svelte";
  import AccountField from "#lib/components/inspector/AccountField.svelte";
  import { fieldId, inputValue as value } from "#lib/components/inspector/fields.ts";
  import PlaceholderHelp from "#lib/components/inspector/PlaceholderHelp.svelte";
  import { Input } from "#lib/components/ui/input/index.js";
  import { Label } from "#lib/components/ui/label/index.js";
  import { Textarea } from "#lib/components/ui/textarea/index.js";
  import type { XConfig } from "#lib/common/types.ts";

  /** Settings fields of X nodes. */
  let {
    nodeId,
    config: x,
    set,
  }: { nodeId: string; config: XConfig; set: (patch: Partial<XConfig>) => void } = $props();

  const fid = (field: string) => fieldId(nodeId, field);
</script>

<AccountField id={fid("account")} provider="x" value={x.account} onchange={(account) => set({ account })} />
<div class="field">
  <Label for={fid("x-action")}>Action</Label>
  <Choice
    id={fid("x-action")}
    value={x.action}
    options={[
      { value: "post", label: "Post" },
      { value: "reply", label: "Reply to a post" },
      { value: "mentions", label: "Read recent mentions" },
    ]}
    onchange={(v) => set({ action: v })}
  />
</div>
{#if x.action === "reply"}
  <div class="field">
    <Label for={fid("x-reply-to")}>Post to reply to (id or address)</Label>
    <Input id={fid("x-reply-to")} class="mono" value={x.replyTo} oninput={(e) => set({ replyTo: value(e) })} />
  </div>
{/if}
{#if x.action === "mentions"}
  <div class="field">
    <Label for={fid("x-max")}>How many</Label>
    <Input
      id={fid("x-max")}
      type="number"
      min="5"
      max="100"
      value={x.maxResults}
      oninput={(e) => set({ maxResults: Number(value(e)) })}
    />
  </div>
  <p class="hint">Outputs a JSON list of posts (id, text, author, time and address), newest first.</p>
{:else}
  <div class="field">
    <Label for={fid("x-text")}>Text</Label>
    <Textarea id={fid("x-text")} rows={4} value={x.text} oninput={(e) => set({ text: value(e) })} />
  </div>
  <PlaceholderHelp />
  <p class="hint">
    Posts publicly as the account straight away; put an <strong>Ask a person</strong> step before this node to check each
    one. Outputs the new post's id and address.
  </p>
{/if}
