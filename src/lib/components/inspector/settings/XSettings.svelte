<script lang="ts">
  import TextField from "#lib/components/controls/TextField.svelte";
  import NumberField from "#lib/components/controls/NumberField.svelte";
  import TextareaField from "#lib/components/controls/TextareaField.svelte";
  import Choice from "#lib/components/controls/Choice.svelte";
  import AccountField from "#lib/components/inspector/fields/AccountField.svelte";
  import AttachmentField from "#lib/components/inspector/fields/AttachmentField.svelte";
  import { fieldId } from "#lib/components/inspector/fields/fields.ts";
  import PlaceholderHelp from "#lib/components/inspector/PlaceholderHelp.svelte";
  import { Label } from "#lib/components/ui/label/index.js";
  import type { XConfig } from "#lib/common/types";

  /** Settings fields of X nodes. */
  let {
    nodeId,
    config: x,
    set,
  }: {
    nodeId: string;
    config: XConfig;
    set: (patch: Partial<XConfig>) => void;
  } = $props();

  const inputId = (field: string) => fieldId(nodeId, field);
</script>

<AccountField id={inputId("account")} provider="x" value={x.account} onchange={(account) => set({ account })} />
<div class="field">
  <Label for={inputId("x-action")}>Action</Label>
  <Choice
    id={inputId("x-action")}
    value={x.action}
    options={[
      { value: "post", label: "Post" },
      { value: "reply", label: "Reply to a post" },
      { value: "mentions", label: "Read recent mentions" },
    ]}
    onchange={(value) => set({ action: value })}
  />
</div>
{#if x.action === "reply"}
  <TextField
    id={inputId("x-reply-to")}
    label="Post to reply to (id or address)"
    class="mono"
    value={x.replyTo}
    onchange={(value) => set({ replyTo: value })}
  />
{/if}
{#if x.action === "mentions"}
  <NumberField
    id={inputId("x-max")}
    label="How many"
    min="5"
    max="100"
    value={x.maxResults}
    onchange={(value) => set({ maxResults: value })}
  />
  <p class="hint">Outputs a JSON list of posts (id, text, author, time and address), newest first.</p>
{:else}
  <TextareaField
    id={inputId("x-text")}
    label="Text"
    rows={4}
    value={x.text}
    onchange={(value) => set({ text: value })}
  />
  <AttachmentField
    id={inputId("x-file")}
    label="Image or video (optional)"
    value={x.file}
    onchange={(file) => set({ file })}
  />
  <PlaceholderHelp />
  <p class="hint">
    Posts publicly as the account straight away; put an <strong>Ask a person</strong> step before this node to check
    each one. An image (up to 5 MB) or MP4 video is a path in the files folder, or an <code>https://</code> address; an account
    connected before this was possible needs reconnecting under Settings. Outputs the new post's id and address.
  </p>
{/if}
