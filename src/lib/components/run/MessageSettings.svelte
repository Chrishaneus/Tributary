<script lang="ts">
  import Choice from "#lib/components/controls/Choice.svelte";
  import SecretName from "#lib/components/controls/SecretName.svelte";
  import Section from "#lib/components/controls/Section.svelte";
  import TextField from "#lib/components/controls/TextField.svelte";
  import CheckField from "#lib/components/inspector/CheckField.svelte";
  import { Button } from "#lib/components/ui/button/index.js";
  import { Label } from "#lib/components/ui/label/index.js";
  import { api } from "#lib/client/api.ts";
  import { listedChats, messageTriggerProblem, newMessageTrigger } from "#lib/common/message-trigger.ts";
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

  function update(patch: Partial<MessageTrigger>) {
    messages = { ...current, ...patch };
  }
</script>

<Section title="Messages" class="messages" bind:open>
  <CheckField
    id="messages-enabled"
    label="Run for each Telegram message"
    checked={current.enabled}
    onchange={(value) => update({ enabled: value })}
  />
  <TextField
    id="messages-token"
    label="Bot token secret"
    class="mono"
    value={current.tokenSecret}
    onchange={(value) => update({ tokenSecret: value })}
  />
  <p class="hint">
    Create a bot by messaging <code>@BotFather</code> on Telegram, and put the token it gives you in <code>.env</code>
    as
    <SecretName name={current.tokenSecret} />.
  </p>
  <div class="field">
    <Label for="messages-from">Who can start runs</Label>
    <Choice
      id="messages-from"
      value={current.from}
      options={[
        { value: "listed", label: "Only these chats" },
        { value: "anyone", label: "Anyone who finds the bot" },
      ]}
      onchange={(value) => update({ from: value })}
    />
  </div>
  {#if current.from === "listed"}
    <TextField
      id="messages-chats"
      label="Chat ids"
      class="mono"
      placeholder="123456789, -1001234567890"
      value={current.chats}
      onchange={(value) => update({ chats: value })}
    />
  {:else}
    <p class="hint">
      Anyone on Telegram can then run this workflow as often as they like, with its model costs and everything its nodes
      can do.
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

  {#if status?.state === "listening"}
    <p class="hint" role="status">Listening as {status.bot}.</p>
  {:else if status?.state === "connecting"}
    <p class="hint" role="status">Connecting to Telegram…</p>
  {:else if status?.state === "failed"}
    <p class="hint error-text" role="status">{status.error}</p>
  {/if}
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
    to the bot: the chat shows up here to allow. Messages are only answered while the server is running.
    {#if !isSaved}Save the workflow to start listening.{:else}Save to apply changes.{/if}
  </p>
</Section>
