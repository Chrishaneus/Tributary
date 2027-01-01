<script lang="ts">
  import TextField from "#lib/components/controls/TextField.svelte";
  import NumberField from "#lib/components/controls/NumberField.svelte";
  import TextareaField from "#lib/components/controls/TextareaField.svelte";
  import Choice from "#lib/components/controls/Choice.svelte";
  import AccountField from "#lib/components/inspector/fields/AccountField.svelte";
  import { fieldId } from "#lib/components/inspector/fields/fields.ts";
  import PageField from "#lib/components/inspector/fields/PageField.svelte";
  import PlaceholderHelp from "#lib/components/inspector/PlaceholderHelp.svelte";
  import { Label } from "#lib/components/ui/label/index.js";
  import type { InstagramConfig } from "#lib/common/types";

  /** Settings fields of Instagram nodes. */
  let {
    nodeId,
    config,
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
  value={config.account}
  onchange={(account) =>
    set({
      account,
      page: "",
    })}
/>
{#if config.account}
  <PageField
    id={inputId("page")}
    account={config.account}
    value={config.page}
    instagram
    onchange={(page) => set({ page })}
  />
{/if}
<div class="field">
  <Label for={inputId("ig-action")}>Action</Label>
  <Choice
    id={inputId("ig-action")}
    value={config.action}
    options={[
      { value: "image", label: "Publish a photo" },
      { value: "reel", label: "Publish a reel (video)" },
      { value: "comments", label: "Read a post's comments" },
      { value: "reply", label: "Reply to a comment" },
    ]}
    onchange={(value) => set({ action: value })}
  />
</div>
{#if config.action === "comments"}
  <div class="row">
    <TextField
      id={inputId("ig-media")}
      label="Media id"
      class="mono"
      value={config.mediaId}
      onchange={(value) => set({ mediaId: value })}
    />
    <NumberField
      id={inputId("ig-limit")}
      label="How many"
      min="1"
      max="50"
      fieldStyle="flex: 0 0 96px"
      value={config.limit}
      onchange={(value) => set({ limit: value })}
    />
  </div>
  <p class="hint">
    Outputs a JSON list of the top-level comments (id, text, username, time and how many replies), newest first.
  </p>
{:else if config.action === "reply"}
  <TextField
    id={inputId("ig-comment")}
    label="Comment id"
    class="mono"
    value={config.commentId}
    onchange={(value) => set({ commentId: value })}
  />
  <TextareaField
    id={inputId("ig-caption")}
    label="Reply"
    rows={4}
    value={config.caption}
    onchange={(value) => set({ caption: value })}
  />
  <p class="hint">
    Replies publicly as the account straight away. A reply to a reply goes under the top comment, and hidden comments
    and live videos can't be answered. Outputs the reply's id.
  </p>
{:else}
  <TextField
    id={inputId("ig-url")}
    label={config.action === "reel" ? "Video (path or address)" : "Photo address"}
    class="mono"
    placeholder={config.action === "reel" ? "videos/clip.mp4" : "https://…"}
    value={config.mediaUrl}
    onchange={(value) => set({ mediaUrl: value })}
  />
  <TextareaField
    id={inputId("ig-caption")}
    label="Caption"
    rows={4}
    value={config.caption}
    onchange={(value) => set({ caption: value })}
  />
  <p class="hint">
    Instagram fetches the file from its address, so it must be public: a JPEG photo, or an MP4 video for a reel. A
    reel's video can also come from the files folder, up to 50 MB. The post is published when Instagram has processed
    it, which can take minutes for a video. Outputs the post's id and address. Instagram allows 100 posts a day through
    apps.
  </p>
{/if}
<PlaceholderHelp />
