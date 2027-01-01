<script lang="ts">
  import TextareaField from "#lib/components/controls/TextareaField.svelte";
  import TextField from "#lib/components/controls/TextField.svelte";
  import NumberField from "#lib/components/controls/NumberField.svelte";
  import Choice from "#lib/components/controls/Choice.svelte";
  import AccountField from "#lib/components/inspector/fields/AccountField.svelte";
  import AttachmentField from "#lib/components/inspector/fields/AttachmentField.svelte";
  import { fieldId } from "#lib/components/inspector/fields/fields.ts";
  import PageField from "#lib/components/inspector/fields/PageField.svelte";
  import PlaceholderHelp from "#lib/components/inspector/PlaceholderHelp.svelte";
  import { Label } from "#lib/components/ui/label/index.js";
  import type { FacebookConfig } from "#lib/common/types";

  /** Settings fields of Facebook nodes. */
  let {
    nodeId,
    config,
    set,
  }: {
    nodeId: string;
    config: FacebookConfig;
    set: (patch: Partial<FacebookConfig>) => void;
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
  <PageField id={inputId("page")} account={config.account} value={config.page} onchange={(page) => set({ page })} />
{/if}
<div class="field">
  <Label for={inputId("fb-action")}>Action</Label>
  <Choice
    id={inputId("fb-action")}
    value={config.action}
    options={[
      { value: "post", label: "Post to the Page" },
      { value: "comments", label: "Read a post's comments" },
      { value: "reply", label: "Reply to a comment" },
    ]}
    onchange={(value) => set({ action: value })}
  />
</div>
{#if config.action === "post"}
  <TextareaField
    id={inputId("fb-message")}
    label="Message"
    rows={4}
    value={config.message}
    onchange={(value) => set({ message: value })}
  />
  <TextField
    id={inputId("fb-link")}
    label="Link (optional)"
    class="mono"
    value={config.link}
    onchange={(value) => set({ link: value })}
  />
  <AttachmentField
    id={inputId("fb-file")}
    label="Or photo or video (optional)"
    value={config.file}
    onchange={(file) => set({ file })}
  />
  <p class="hint">
    Posts publicly as the Page straight away. A photo (up to 10 MB) or video is a path in the files folder, or an <code>
      https://
    </code> address. Outputs the new post's id and address.
  </p>
{:else if config.action === "reply"}
  <TextField
    id={inputId("fb-comment")}
    label="Comment id"
    class="mono"
    value={config.commentId}
    onchange={(value) => set({ commentId: value })}
  />
  <TextareaField
    id={inputId("fb-message")}
    label="Reply"
    rows={4}
    value={config.message}
    onchange={(value) => set({ message: value })}
  />
  <p class="hint">
    Replies publicly as the Page straight away; a post's id comments on the post. An account connected before this was
    possible needs reconnecting under Settings. Outputs the reply's id.
  </p>
{:else}
  <div class="row">
    <TextField
      id={inputId("fb-post")}
      label="Post id"
      class="mono"
      value={config.postId}
      onchange={(value) => set({ postId: value })}
    />
    <NumberField
      id={inputId("fb-limit")}
      label="How many"
      min="1"
      max="100"
      fieldStyle="flex: 0 0 96px"
      value={config.limit}
      onchange={(value) => set({ limit: value })}
    />
  </div>
  <p class="hint">Outputs a JSON list of the top-level comments (id, message, who, when and how many replies).</p>
{/if}
<PlaceholderHelp />
