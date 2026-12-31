<script lang="ts">
  import Choice from "#lib/components/controls/Choice.svelte";
  import AccountField from "#lib/components/inspector/AccountField.svelte";
  import ChatWebhookFields from "#lib/components/inspector/ChatWebhookFields.svelte";
  import { fieldId, inputValue as value } from "#lib/components/inspector/fields.ts";
  import PlaceholderHelp from "#lib/components/inspector/PlaceholderHelp.svelte";
  import { Input } from "#lib/components/ui/input/index.js";
  import { Label } from "#lib/components/ui/label/index.js";
  import { Textarea } from "#lib/components/ui/textarea/index.js";
  import type { TeamsConfig } from "#lib/common/types.ts";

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
    onchange={(v) => set({ via: v })}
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
      onchange={(v) => set({ action: v })}
    />
  </div>
  {#if config.action === "reply"}
    <div class="field">
      <Label for={inputId("teams-message")}>Message to reply to</Label>
      <Input
        id={inputId("teams-message")}
        class="mono"
        value={config.message}
        oninput={(e) => set({ message: value(e) })}
      />
    </div>
  {/if}
  {#if config.action === "channel" || config.action === "read-channel" || config.action === "reply"}
    <div class="field">
      <Label for={inputId("teams-channel")}>
        Channel{config.action === "reply" ? " (if the message is an id)" : ""}
      </Label>
      <Input
        id={inputId("teams-channel")}
        class="mono"
        value={config.channel}
        oninput={(e) => set({ channel: value(e) })}
      />
    </div>
  {/if}
  {#if config.action === "chat" || config.action === "read-chat"}
    <div class="field">
      <Label for={inputId("teams-chat")}>Chat</Label>
      <Input id={inputId("teams-chat")} class="mono" value={config.chat} oninput={(e) => set({ chat: value(e) })} />
    </div>
  {/if}
  {#if sends}
    <div class="field">
      <Label for={inputId("teams-text")}>Message</Label>
      <Textarea id={inputId("teams-text")} rows={5} value={config.text} oninput={(e) => set({ text: value(e) })} />
    </div>
    <div class="field">
      <Label for={inputId("teams-format")}>Format</Label>
      <Choice
        id={inputId("teams-format")}
        value={config.format}
        options={[
          { value: "text", label: "Plain text" },
          { value: "html", label: "HTML" },
        ]}
        onchange={(v) => set({ format: v })}
      />
    </div>
    <PlaceholderHelp />
  {:else if config.action !== "list"}
    <div class="field" style="max-width: 120px">
      <Label for={inputId("teams-limit")}>How many</Label>
      <Input
        id={inputId("teams-limit")}
        type="number"
        min="1"
        max="50"
        value={config.limit}
        oninput={(e) => set({ limit: Number(value(e)) })}
      />
    </div>
  {/if}
  <p class="hint">
    {#if config.action === "list"}
      Outputs the account's teams with their channels, and its recent chats, each with the value to paste into the
      Channel or Chat field.
    {:else if sends}
      Posts as the signed-in person. Paste links from Teams: a channel's ⋯ menu › Get link to channel, or a message's ⋯
      menu › Copy link. The node passes its input on.
    {:else if config.action === "read-channel"}
      Outputs a JSON list of the newest messages. Reading channels needs an administrator's consent: connect with
      <strong>Connect with reading channel messages</strong> under Settings.
    {:else}
      Outputs a JSON list of the newest messages.
    {/if}
  </p>
{/if}
