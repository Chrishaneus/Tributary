<script lang="ts">
  import TextField from "#lib/components/controls/TextField.svelte";
  import TextareaField from "#lib/components/controls/TextareaField.svelte";
  import NumberField from "#lib/components/controls/NumberField.svelte";
  import Choice from "#lib/components/controls/Choice.svelte";
  import AccountField from "#lib/components/inspector/fields/AccountField.svelte";
  import AttachmentField from "#lib/components/inspector/fields/AttachmentField.svelte";
  import { fieldId } from "#lib/components/inspector/fields/fields.ts";
  import PageField from "#lib/components/inspector/fields/PageField.svelte";
  import PlaceholderHelp from "#lib/components/inspector/PlaceholderHelp.svelte";
  import { Label } from "#lib/components/ui/label/index.js";
  import type { MessengerConfig } from "#lib/common/types";

  /** Settings fields of Messenger nodes. */
  let {
    nodeId,
    config: ms,
    set,
  }: {
    nodeId: string;
    config: MessengerConfig;
    set: (patch: Partial<MessengerConfig>) => void;
  } = $props();

  const inputId = (field: string) => fieldId(nodeId, field);
</script>

<AccountField
  id={inputId("account")}
  provider="meta"
  value={ms.account}
  onchange={(account) =>
    set({
      account,
      page: "",
    })}
/>
{#if ms.account}
  <PageField id={inputId("page")} account={ms.account} value={ms.page} onchange={(page) => set({ page })} />
{/if}
<div class="field">
  <Label for={inputId("ms-action")}>Action</Label>
  <Choice
    id={inputId("ms-action")}
    value={ms.action}
    options={[
      { value: "send", label: "Send a message" },
      { value: "conversations", label: "List the Page's conversations" },
    ]}
    onchange={(value) => set({ action: value })}
  />
</div>
{#if ms.action === "send"}
  <TextField
    id={inputId("ms-to")}
    label="To (the person's id)"
    class="mono"
    value={ms.recipient}
    onchange={(value) => set({ recipient: value })}
  />
  <TextareaField
    id={inputId("ms-text")}
    label="Message"
    rows={4}
    value={ms.text}
    onchange={(value) => set({ text: value })}
  />
  <AttachmentField id={inputId("ms-file")} value={ms.file} onchange={(file) => set({ file })} />
  <div class="field">
    <Label for={inputId("ms-tag")}>After 24 hours</Label>
    <Choice
      id={inputId("ms-tag")}
      value={ms.tag}
      options={[
        { value: "none", label: "Only within 24 hours" },
        { value: "HUMAN_AGENT", label: "Human agent: a person's reply, within 7 days" },
        { value: "ACCOUNT_UPDATE", label: "Account update" },
        { value: "CONFIRMED_EVENT_UPDATE", label: "Confirmed event update" },
        { value: "POST_PURCHASE_UPDATE", label: "Post-purchase update" },
      ]}
      onchange={(value) => set({ tag: value })}
    />
  </div>
  <PlaceholderHelp />
  <p class="hint">
    A Page can message only people who wrote to it, within 24 hours of their last message. After that, a tag lets it
    send only that kind of message; Meta refuses anything promotional, and the Human agent tag needs Meta's approval. A
    file is a path in the files folder, or an <code>https://</code> address, and arrives as a message before the text.
    The node passes its input on. In a workflow that the Page's messages start (<strong>Messages</strong> in the side
    panel), <code>{"{{message.chat}}"}</code> is who wrote.
  </p>
{:else}
  <NumberField
    id={inputId("ms-limit")}
    label="How many"
    min="1"
    max="100"
    fieldStyle="max-width: 120px"
    value={ms.limit}
    onchange={(value) => set({ limit: value })}
  />
  <p class="hint">Outputs a JSON list of the newest conversations, with each person's id for sending.</p>
{/if}
<p class="hint">
  Connect the account with <strong>Connect with Messenger</strong> under Settings, which asks for permission to send Page
  messages; Meta must have approved the app for it.
</p>
