<script lang="ts">
  import Choice from "#lib/components/controls/Choice.svelte";
  import CheckField from "#lib/components/inspector/CheckField.svelte";
  import { fieldId, inputValue as value } from "#lib/components/inspector/fields.ts";
  import PlaceholderHelp from "#lib/components/inspector/PlaceholderHelp.svelte";
  import { Input } from "#lib/components/ui/input/index.js";
  import { Label } from "#lib/components/ui/label/index.js";
  import { Textarea } from "#lib/components/ui/textarea/index.js";
  import type { TelegramConfig } from "#lib/common/types.ts";

  /** Settings fields of Telegram nodes. */
  let {
    nodeId,
    config: tg,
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
    value={tg.action}
    options={[
      { value: "send", label: "Send a message" },
      { value: "updates", label: "Read recent messages" },
    ]}
    onchange={(v) => set({ action: v })}
  />
</div>
{#if tg.action === "send"}
  <div class="field">
    <Label for={inputId("tg-chat")}>Chat</Label>
    <Input id={inputId("tg-chat")} class="mono" value={tg.chatId} oninput={(e) => set({ chatId: value(e) })} />
  </div>
  <div class="field">
    <Label for={inputId("tg-text")}>Message</Label>
    <Textarea id={inputId("tg-text")} rows={5} value={tg.text} oninput={(e) => set({ text: value(e) })} />
  </div>
  <div class="row">
    <div class="field">
      <Label for={inputId("tg-format")}>Formatting</Label>
      <Choice
        id={inputId("tg-format")}
        value={tg.parseMode}
        options={[
          { value: "none", label: "Plain text" },
          { value: "MarkdownV2", label: "MarkdownV2" },
          { value: "HTML", label: "HTML" },
        ]}
        onchange={(v) => set({ parseMode: v })}
      />
    </div>
    <div class="field">
      <Label for={inputId("tg-reply")}>Reply to (optional)</Label>
      <Input id={inputId("tg-reply")} class="mono" value={tg.replyTo} oninput={(e) => set({ replyTo: value(e) })} />
    </div>
  </div>
  <CheckField
    id={inputId("tg-silent")}
    label="Send silently"
    checked={tg.silent}
    onchange={(v) => set({ silent: v })}
  />
  <PlaceholderHelp />
  <p class="hint">
    The chat is its id, such as <code>-1001234567890</code>, or a public channel's <code>@name</code>. A person must
    have started a chat with the bot first, and the bot must be in the group, or an admin of the channel. The node
    passes its input on.
  </p>
{:else}
  <div class="field" style="max-width: 120px">
    <Label for={inputId("tg-limit")}>How many</Label>
    <Input
      id={inputId("tg-limit")}
      type="number"
      min="1"
      max="100"
      value={tg.limit}
      oninput={(e) => set({ limit: Number(value(e)) })}
    />
  </div>
  <p class="hint">
    Outputs a JSON list of the messages the bot got in the last 24 hours, with each chat's id: send the bot a message,
    then run this to find a chat's id. It doesn't work while the bot has a webhook set.
  </p>
{/if}
<div class="field">
  <Label for={inputId("tg-token")}>Bot token secret</Label>
  <Input id={inputId("tg-token")} class="mono" value={tg.tokenSecret} oninput={(e) => set({ tokenSecret: value(e) })} />
</div>
<p class="hint">
  Create a bot by messaging <code>@BotFather</code> on Telegram, and put the token it gives you in <code>.env</code> as
  <code>SECRET_{tg.tokenSecret || "NAME"}</code>.
</p>
