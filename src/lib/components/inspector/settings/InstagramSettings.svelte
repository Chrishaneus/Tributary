<script lang="ts">
  import Choice from "#lib/components/controls/Choice.svelte";
  import AccountField from "#lib/components/inspector/AccountField.svelte";
  import { fieldId, inputValue as value } from "#lib/components/inspector/fields.ts";
  import PageField from "#lib/components/inspector/PageField.svelte";
  import PlaceholderHelp from "#lib/components/inspector/PlaceholderHelp.svelte";
  import { Input } from "#lib/components/ui/input/index.js";
  import { Label } from "#lib/components/ui/label/index.js";
  import { Textarea } from "#lib/components/ui/textarea/index.js";
  import type { InstagramConfig } from "#lib/common/types.ts";

  /** Settings fields of Instagram nodes. */
  let {
    nodeId,
    config: ig,
    set,
  }: {
    nodeId: string;
    config: InstagramConfig;
    set: (patch: Partial<InstagramConfig>) => void;
  } = $props();

  const inputId = (field: string) => fieldId(nodeId, field);
</script>

<AccountField
  id={inputId("account")}
  provider="meta"
  value={ig.account}
  onchange={(account) => set({ account, page: "" })}
/>
{#if ig.account}
  <PageField id={inputId("page")} account={ig.account} value={ig.page} instagram onchange={(page) => set({ page })} />
{/if}
<div class="field">
  <Label for={inputId("ig-action")}>Action</Label>
  <Choice
    id={inputId("ig-action")}
    value={ig.action}
    options={[
      { value: "image", label: "Publish a photo" },
      { value: "reel", label: "Publish a reel (video)" },
      { value: "comments", label: "Read a post's comments" },
    ]}
    onchange={(v) => set({ action: v })}
  />
</div>
{#if ig.action === "comments"}
  <div class="row">
    <div class="field">
      <Label for={inputId("ig-media")}>Media id</Label>
      <Input id={inputId("ig-media")} class="mono" value={ig.mediaId} oninput={(e) => set({ mediaId: value(e) })} />
    </div>
    <div class="field" style="flex: 0 0 96px">
      <Label for={inputId("ig-limit")}>How many</Label>
      <Input
        id={inputId("ig-limit")}
        type="number"
        min="1"
        max="50"
        value={ig.limit}
        oninput={(e) => set({ limit: Number(value(e)) })}
      />
    </div>
  </div>
  <p class="hint">Outputs a JSON list of the top-level comments (id, text, username and time), newest first.</p>
{:else}
  <div class="field">
    <Label for={inputId("ig-url")}>{ig.action === "reel" ? "Video address" : "Photo address"}</Label>
    <Input
      id={inputId("ig-url")}
      class="mono"
      value={ig.mediaUrl}
      oninput={(e) => set({ mediaUrl: value(e) })}
      placeholder="https://…"
    />
  </div>
  <div class="field">
    <Label for={inputId("ig-caption")}>Caption</Label>
    <Textarea id={inputId("ig-caption")} rows={4} value={ig.caption} oninput={(e) => set({ caption: value(e) })} />
  </div>
  <p class="hint">
    Instagram fetches the file from its address, so it must be public: a JPEG photo, or an MP4 video for a reel. The
    post is published when Instagram has processed it, which can take minutes for a video. Outputs the post's id and
    address. Instagram allows 100 posts a day through apps.
  </p>
{/if}
<PlaceholderHelp />
