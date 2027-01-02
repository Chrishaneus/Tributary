<script lang="ts">
  import Choice from "#lib/components/controls/Choice.svelte";
  import Section from "#lib/components/controls/Section.svelte";
  import TextField from "#lib/components/controls/TextField.svelte";
  import MessageServiceFields from "#lib/components/run/triggers/MessageServiceFields.svelte";
  import MessageStatus from "#lib/components/run/triggers/MessageStatus.svelte";
  import CheckField from "#lib/components/inspector/fields/CheckField.svelte";
  import { Button } from "#lib/components/ui/button/index.js";
  import { Label } from "#lib/components/ui/label/index.js";
  import { api } from "#lib/client/api/endpoints.ts";
  import {
    listedChats,
    messageTriggerProblem,
    newMessageTrigger,
  } from "#lib/common/messaging/message-trigger.ts";
  import type { MessageTrigger, MessageTriggerStatus } from "#lib/common/types";

  let {
    messages = $bindable(),
    workflowId,
    isSaved,
  }: {
    messages: MessageTrigger | undefined;
    workflowId: string;
    isSaved: boolean;
  } = $props();

  /** How often to ask how the bot is doing while the section is open. */
  const POLL_MS = 3000;

  const CHAT_EXAMPLES: Record<MessageTrigger["service"], string> = {
    telegram: "123456789, -1001234567890",
    whatsapp: "447700900123",
    messenger: "24680135792468013",
    viber: "01234567890A=",
  };

  let open = $state(false);
  let status = $state<MessageTriggerStatus>();

  const current = $derived(messages ?? newMessageTrigger());
  const problem = $derived(current.enabled ? messageTriggerProblem(current) : undefined);
  const listed = $derived(listedChats(current.chats));
  /** Chats that wrote but may not start runs; the ones added since are only saved with the workflow. */
  const ignored = $derived(
    current.from === "listed" ? (status?.ignored ?? []).filter(({ chat }) => !listed.includes(chat)) : [],
  );

  $effect(() => {
    status = undefined;
    if (!open || !isSaved) {
      return;
    }

    const id = workflowId;
    let closed = false;
    const load = async () => {
      const loaded = await api.messageTriggerStatus(id).catch(() => undefined);
      if (!closed) {
        status = loaded;
      }
    };

    load();
    const timer = setInterval(load, POLL_MS);

    return () => {
      closed = true;
      clearInterval(timer);
    };
  });

  /** The secrets, number and chats of one service mean nothing to another. */
  function changeService(service: MessageTrigger["service"]) {
    const { enabled, from, reply } = current;
    messages = { ...newMessageTrigger(service), enabled, from, reply };
  }

  function update(patch: Partial<MessageTrigger>) {
    messages = { ...current, ...patch };
  }
</script>

<Section title="Messages" class="messages" bind:open>
  <CheckField
    id="messages-enabled"
    label="Run for each message"
    checked={current.enabled}
    onchange={(value) => update({ enabled: value })}
  />
  <div class="field">
    <Label for="messages-service">Service</Label>
    <Choice
      id="messages-service"
      value={current.service}
      options={[
        { value: "telegram", label: "Telegram" },
        { value: "whatsapp", label: "WhatsApp" },
        { value: "messenger", label: "Messenger" },
        { value: "viber", label: "Viber" },
      ]}
      onchange={changeService}
    />
  </div>
  <MessageServiceFields trigger={current} {update} />
  <div class="field">
    <Label for="messages-from">Who can start runs</Label>
    <Choice
      id="messages-from"
      value={current.from}
      options={[
        { value: "listed", label: "Only these chats" },
        { value: "anyone", label: "Anyone who writes" },
      ]}
      onchange={(value) => update({ from: value })}
    />
  </div>
  {#if current.from === "listed"}
    <TextField
      id="messages-chats"
      label="Chat ids"
      class="mono"
      placeholder={CHAT_EXAMPLES[current.service]}
      value={current.chats}
      onchange={(value) => update({ chats: value })}
    />
  {:else}
    <p class="hint">
      Anyone who finds the bot, number or Page can then run this workflow as often as they like, with its model costs
      and everything its nodes can do.
    </p>
  {/if}
  <CheckField
    id="messages-reply"
    label="Answer with the result"
    checked={current.reply}
    onchange={(value) => update({ reply: value })}
  />
  {#if current.enabled && current.from === "listed" && listed.length === 0}
    <p class="hint">No chats are listed yet, so no message starts a run.</p>
  {/if}
  {#if problem}<p class="hint error-text">{problem}</p>{/if}

  {#if status?.service === current.service}<MessageStatus service={current.service} {status} />{/if}
  {#if ignored.length > 0}
    <p class="hint">Ignored lately:</p>
    {#each ignored as { chat, name } (chat)}
      <div class="flex items-center gap-2">
        <span class="hint">{name} <code>{chat}</code></span>
        <Button size="xs" variant="outline" onclick={() => update({ chats: [...listed, chat].join(", ") })}>
          Allow
        </Button>
      </div>
    {/each}
  {/if}

  <p class="hint">
    The message's text is the run input, and <code>{"{{message.chat}}"}</code>, <code>{"{{message.id}}"}</code> and
    <code>{"{{message.from}}"}</code> tell nodes where it came from. To find a chat's id, turn this on, save, and write
    a message: the chat shows up here to allow. Messages are only answered while the server is running.
    {#if !isSaved}Save the workflow to start listening.{:else}Save to apply changes.{/if}
  </p>
</Section>
