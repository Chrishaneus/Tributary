<script lang="ts">
  import TextField from "#lib/components/controls/TextField.svelte";
  import TextareaField from "#lib/components/controls/TextareaField.svelte";
  import Choice from "#lib/components/controls/Choice.svelte";
  import AccountField from "#lib/components/inspector/fields/AccountField.svelte";
  import AttachmentField from "#lib/components/inspector/fields/AttachmentField.svelte";
  import { fieldId } from "#lib/components/inspector/fields/fields.ts";
  import PlaceholderHelp from "#lib/components/inspector/PlaceholderHelp.svelte";
  import { Label } from "#lib/components/ui/label/index.js";
  import type { LinkedInConfig } from "#lib/common/types";

  /** Settings fields of LinkedIn nodes. */
  let {
    nodeId,
    config,
    set,
  }: {
    nodeId: string;
    config: LinkedInConfig;
    set: (patch: Partial<LinkedInConfig>) => void;
  } = $props();

  const inputId = (field: string) => fieldId(nodeId, field);
</script>

<AccountField
  id={inputId("account")}
  provider="linkedin"
  value={config.account}
  onchange={(account) => set({ account })}
/>
<div class="field">
  <Label for={inputId("li-action")}>Action</Label>
  <Choice
    id={inputId("li-action")}
    value={config.action}
    options={[
      { value: "post", label: "Post" },
      { value: "comment", label: "Comment on a post or comment" },
    ]}
    onchange={(value) => set({ action: value })}
  />
</div>
<div class="field">
  <Label for={inputId("li-author")}>{config.action === "comment" ? "Comment as" : "Post as"}</Label>
  <Choice
    id={inputId("li-author")}
    value={config.author}
    options={[
      { value: "person", label: "The account's member" },
      { value: "organization", label: "A company page" },
    ]}
    onchange={(value) =>
      set({
        author: value,
        ...(value === "organization" ? { visibility: "PUBLIC" } : {}),
      })}
  />
</div>
{#if config.author === "organization"}
  <TextField
    id={inputId("li-org")}
    label="Organization id"
    class="mono"
    placeholder="12345678"
    value={config.organizationId}
    onchange={(value) => set({ organizationId: value })}
  />
  <p class="hint">
    Needs the account connected with <strong>Connect with company pages</strong> in Settings (LinkedIn must have approved
    the app for it), and an admin or content admin role on the page.
  </p>
{:else if config.action === "post"}
  <div class="field">
    <Label for={inputId("li-visibility")}>Who sees it</Label>
    <Choice
      id={inputId("li-visibility")}
      value={config.visibility}
      options={[
        { value: "PUBLIC", label: "Anyone" },
        { value: "CONNECTIONS", label: "Connections only" },
      ]}
      onchange={(value) => set({ visibility: value })}
    />
  </div>
{/if}
{#if config.action === "comment"}
  <TextField
    id={inputId("li-reply-to")}
    label="Post or comment to answer (address or URN)"
    class="mono"
    value={config.replyTo}
    onchange={(value) => set({ replyTo: value })}
  />
{/if}
<TextareaField
  id={inputId("li-text")}
  label="Text"
  rows={6}
  value={config.text}
  onchange={(value) => set({ text: value })}
/>
<PlaceholderHelp />
{#if config.action === "post"}
  <AttachmentField
    id={inputId("li-file")}
    label="Image (optional)"
    value={config.file}
    onchange={(file) => set({ file })}
  />
  <p class="hint">
    Posts straight away. An image is a JPEG, PNG or GIF: a path in the files folder, or an <code>https://</code> address.
    Outputs the new post's id and address.
  </p>
{:else}
  <p class="hint">
    Comments publicly straight away. To answer a comment, choose <strong>Copy link to comment</strong> in its menu on LinkedIn.
    Outputs the new comment's id and the post's address.
  </p>
{/if}
