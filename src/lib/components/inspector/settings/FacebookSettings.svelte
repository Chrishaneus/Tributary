<script lang="ts">
  import Choice from "#lib/components/controls/Choice.svelte";
  import AccountField from "#lib/components/inspector/AccountField.svelte";
  import { fieldId, inputValue as value } from "#lib/components/inspector/fields.ts";
  import PageField from "#lib/components/inspector/PageField.svelte";
  import PlaceholderHelp from "#lib/components/inspector/PlaceholderHelp.svelte";
  import { Input } from "#lib/components/ui/input/index.js";
  import { Label } from "#lib/components/ui/label/index.js";
  import { Textarea } from "#lib/components/ui/textarea/index.js";
  import type { FacebookConfig } from "#lib/common/types.ts";

  /** Settings fields of Facebook nodes. */
  let {
    nodeId,
    config: fb,
    set,
  }: { nodeId: string; config: FacebookConfig; set: (patch: Partial<FacebookConfig>) => void } = $props();

  const fid = (field: string) => fieldId(nodeId, field);
</script>

<AccountField
  id={fid("account")}
  provider="meta"
  value={fb.account}
  onchange={(account) => set({ account, page: "" })}
/>
{#if fb.account}
  <PageField id={fid("page")} account={fb.account} value={fb.page} onchange={(page) => set({ page })} />
{/if}
<div class="field">
  <Label for={fid("fb-action")}>Action</Label>
  <Choice
    id={fid("fb-action")}
    value={fb.action}
    options={[
      { value: "post", label: "Post to the Page" },
      { value: "comments", label: "Read a post's comments" },
    ]}
    onchange={(v) => set({ action: v })}
  />
</div>
{#if fb.action === "post"}
  <div class="field">
    <Label for={fid("fb-message")}>Message</Label>
    <Textarea id={fid("fb-message")} rows={4} value={fb.message} oninput={(e) => set({ message: value(e) })} />
  </div>
  <div class="field">
    <Label for={fid("fb-link")}>Link (optional)</Label>
    <Input id={fid("fb-link")} class="mono" value={fb.link} oninput={(e) => set({ link: value(e) })} />
  </div>
  <p class="hint">Posts publicly as the Page straight away. Outputs the new post's id and address.</p>
{:else}
  <div class="row">
    <div class="field">
      <Label for={fid("fb-post")}>Post id</Label>
      <Input id={fid("fb-post")} class="mono" value={fb.postId} oninput={(e) => set({ postId: value(e) })} />
    </div>
    <div class="field" style="flex: 0 0 96px">
      <Label for={fid("fb-limit")}>How many</Label>
      <Input
        id={fid("fb-limit")}
        type="number"
        min="1"
        max="100"
        value={fb.limit}
        oninput={(e) => set({ limit: Number(value(e)) })}
      />
    </div>
  </div>
  <p class="hint">Outputs a JSON list of the top-level comments (id, message, who and when).</p>
{/if}
<PlaceholderHelp />
