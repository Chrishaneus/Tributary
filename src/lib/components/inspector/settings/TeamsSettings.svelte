<script lang="ts">
  import TextField from "#lib/components/controls/TextField.svelte";
  import TextareaField from "#lib/components/controls/TextareaField.svelte";
  import NumberField from "#lib/components/controls/NumberField.svelte";
  import Choice from "#lib/components/controls/Choice.svelte";
  import AccountField from "#lib/components/inspector/fields/AccountField.svelte";
  import ChatWebhookFields from "#lib/components/inspector/fields/ChatWebhookFields.svelte";
  import AttachmentField from "#lib/components/inspector/fields/AttachmentField.svelte";
  import { fieldId } from "#lib/components/inspector/fields/fields.ts";
  import PlaceholderHelp from "#lib/components/inspector/PlaceholderHelp.svelte";
  import { Label } from "#lib/components/ui/label/index.js";
  import type { TeamsConfig } from "#lib/common/types";

  /** Settings fields of Teams message nodes. */
  let {
    nodeId,
    config,
    set,
  }: {
    nodeId: string;
    config: TeamsConfig;
    set: (patch: Partial<TeamsConfig>) => void;
  } = $props();

  const inputId = (field: string) => fieldId(nodeId, field);
  const sends = $derived(config.action === "channel" || config.action === "reply" || config.action === "chat");
</script>

<div class="field">
  <Label for={inputId("teams-via")}>Send with</Label>
  <Choice
    id={inputId("teams-via")}
    value={config.via}
    options={[
      { value: "webhook", label: "A channel's webhook" },
      { value: "account", label: "A connected account" },
    ]}
    onchange={(value) => set({ via: value })}
  />
</div>
{#if config.via === "webhook"}
  <ChatWebhookFields {nodeId} {config} {set}>
    {#snippet help()}
      In Teams, open the channel's ⋯ menu → Workflows, and pick "Post to a channel when a webhook request is received";
      copy the URL it gives you. The message is sent as an Adaptive Card, and markdown such as
      <code>**bold**</code> works.
    {/snippet}
  </ChatWebhookFields>
{:else}
  <AccountField
    id={inputId("account")}
    provider="microsoft"
    value={config.account}
    onchange={(account) => set({ account })}
  />
  <div class="field">
    <Label for={inputId("teams-action")}>Action</Label>
    <Choice
      id={inputId("teams-action")}
      value={config.action}
      options={[
        { value: "channel", label: "Post to a channel" },
        { value: "reply", label: "Reply in a channel thread" },
        { value: "chat", label: "Send to a chat" },
        { value: "read-channel", label: "Read a channel's messages" },
        { value: "read-chat", label: "Read a chat's messages" },
        { value: "list", label: "List teams, channels and chats" },
      ]}
      onchange={(value) => set({ action: value })}
    />
  </div>
  {#if config.action === "reply"}
    <TextField
      id={inputId("teams-message")}
      label="Message to reply to"
      class="mono"
      value={config.message}
      onchange={(value) => set({ message: value })}
    />
  {/if}
  {#if config.action === "channel" || config.action === "read-channel" || config.action === "reply"}
    <TextField
      id={inputId("teams-channel")}
      label={`Channel${config.action === "reply" ? " (if the message is an id)" : ""}`}
      class="mono"
      value={config.channel}
      onchange={(value) => set({ channel: value })}
    />
  {/if}
  {#if config.action === "chat" || config.action === "read-chat"}
    <TextField
      id={inputId("teams-chat")}
      label="Chat"
      class="mono"
      value={config.chat}
      onchange={(value) => set({ chat: value })}
    />
  {/if}
  {#if sends}
    <TextareaField
      id={inputId("teams-text")}
      label="Message"
      rows={5}
      value={config.text}
      onchange={(value) => set({ text: value })}
    />
    <AttachmentField
      id={inputId("teams-file")}
      label="Image (optional)"
      value={config.file}
      onchange={(file) => set({ file })}
    />
    <div class="field">
      <Label for={inputId("teams-format")}>Format</Label>
      <Choice
        id={inputId("teams-format")}
        value={config.format}
        options={[
          { value: "text", label: "Plain text" },
          { value: "html", label: "HTML" },
        ]}
        onchange={(value) => set({ format: value })}
      />
    </div>
    <PlaceholderHelp />
  {:else if config.action !== "list"}
    <NumberField
      id={inputId("teams-limit")}
      label="How many"
      min="1"
      max="50"
      fieldStyle="max-width: 120px"
      value={config.limit}
      onchange={(value) => set({ limit: value })}
    />
  {/if}
  <p class="hint">
    {#if config.action === "list"}
      Outputs the account's teams with their channels, and its recent chats, each with the value to paste into the
      Channel or Chat field.
    {:else if sends}
      Posts as the signed-in person. Paste links from Teams: a channel's ⋯ menu › Get link to channel, or a message's ⋯
      menu › Copy link. An image is a path in the files folder, or an <code>https://</code> address, up to 4 MB. The node
      passes its input on.
    {:else if config.action === "read-channel"}
      Outputs a JSON list of the newest messages. Reading channels needs an administrator's consent: connect with
      <strong>Connect with reading channel messages</strong> under Settings.
    {:else}
      Outputs a JSON list of the newest messages.
    {/if}
  </p>
{/if}
