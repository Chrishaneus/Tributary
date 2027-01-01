<script lang="ts">
  import SecretName from "#lib/components/controls/SecretName.svelte";
  import TextField from "#lib/components/controls/TextField.svelte";
  import TextareaField from "#lib/components/controls/TextareaField.svelte";
  import NumberField from "#lib/components/controls/NumberField.svelte";
  import Choice from "#lib/components/controls/Choice.svelte";
  import CheckField from "#lib/components/inspector/fields/CheckField.svelte";
  import AttachmentField from "#lib/components/inspector/fields/AttachmentField.svelte";
  import { fieldId } from "#lib/components/inspector/fields/fields.ts";
  import PlaceholderHelp from "#lib/components/inspector/PlaceholderHelp.svelte";
  import { Label } from "#lib/components/ui/label/index.js";
  import type { TelegramConfig } from "#lib/common/types";

  /** Settings fields of Telegram nodes. */
  let {
    nodeId,
    config,
    set,
  }: {
    nodeId: string;
    config: TelegramConfig;
    set: (patch: Partial<TelegramConfig>) => void;
  } = $props();

  const inputId = (field: string) => fieldId(nodeId, field);
</script>

<div class="field">
  <Label for={inputId("tg-action")}>Action</Label>
  <Choice
    id={inputId("tg-action")}
    value={config.action}
    options={[
      { value: "send", label: "Send a message" },
      { value: "updates", label: "Read recent messages" },
    ]}
    onchange={(value) => set({ action: value })}
  />
</div>
{#if config.action === "send"}
  <TextField
    id={inputId("tg-chat")}
    label="Chat"
    class="mono"
    value={config.chatId}
    onchange={(value) => set({ chatId: value })}
  />
  <TextareaField
    id={inputId("tg-text")}
    label="Message"
    rows={5}
    value={config.text}
    onchange={(value) => set({ text: value })}
  />
  <AttachmentField id={inputId("tg-file")} value={config.file} onchange={(file) => set({ file })} />
  <div class="row">
    <div class="field">
      <Label for={inputId("tg-format")}>Formatting</Label>
      <Choice
        id={inputId("tg-format")}
        value={config.parseMode}
        options={[
          { value: "none", label: "Plain text" },
          { value: "MarkdownV2", label: "MarkdownV2" },
          { value: "HTML", label: "HTML" },
        ]}
        onchange={(value) => set({ parseMode: value })}
      />
    </div>
    <TextField
      id={inputId("tg-reply")}
      label="Reply to (optional)"
      class="mono"
      value={config.replyTo}
      onchange={(value) => set({ replyTo: value })}
    />
  </div>
  <CheckField
    id={inputId("tg-silent")}
    label="Send silently"
    checked={config.silent}
    onchange={(value) => set({ silent: value })}
  />
  <PlaceholderHelp />
  <p class="hint">
    The chat is its id, such as <code>-1001234567890</code>, or a public channel's <code>@name</code>. A person must
    have started a chat with the bot first, and the bot must be in the group, or an admin of the channel. A file is a
    path in the files folder, or an <code>https://</code> address: photos, videos and music show as such, an
    <code>.ogg</code>
    recording as a voice message, and the text becomes the caption. The node passes its input on. In a workflow that Telegram
    messages start (<strong>Messages</strong> in the side panel),
    <code>{"{{message.chat}}"}</code> is the chat and <code>{"{{message.id}}"}</code> the message to reply to.
  </p>
{:else}
  <NumberField
    id={inputId("tg-limit")}
    label="How many"
    min="1"
    max="100"
    fieldStyle="max-width: 120px"
    value={config.limit}
    onchange={(value) => set({ limit: value })}
  />
  <p class="hint">
    Outputs a JSON list of the messages the bot got in the last 24 hours, with each chat's id: send the bot a message,
    then run this to find a chat's id. It doesn't work while the bot has a webhook set, or while a workflow listens to
    its messages.
  </p>
{/if}
<TextField
  id={inputId("tg-token")}
  label="Bot token secret"
  class="mono"
  value={config.tokenSecret}
  onchange={(value) => set({ tokenSecret: value })}
/>
<p class="hint">
  Create a bot by messaging <code>@BotFather</code> on Telegram, and put the token it gives you in <code>.env</code> as
  <SecretName name={config.tokenSecret} />.
</p>
