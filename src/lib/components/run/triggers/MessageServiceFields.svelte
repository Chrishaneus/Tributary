<script lang="ts">
  import SecretField from "#lib/components/controls/SecretField.svelte";
  import TextField from "#lib/components/controls/TextField.svelte";
  import AccountField from "#lib/components/inspector/fields/AccountField.svelte";
  import PageField from "#lib/components/inspector/fields/PageField.svelte";
  import type { MessageTrigger } from "#lib/common/types";

  /** What a message trigger needs to get its service's messages. */
  let {
    trigger,
    update,
  }: {
    trigger: MessageTrigger;
    update: (patch: Partial<MessageTrigger>) => void;
  } = $props();
</script>

{#if trigger.service === "messenger"}
  <AccountField
    id="messages-account"
    provider="meta"
    value={trigger.account}
    onchange={(account) =>
      update({
        account,
        page: "",
      })}
  />
  {#if trigger.account}
    <PageField
      id="messages-page"
      account={trigger.account}
      value={trigger.page}
      onchange={(page) => update({ page })}
    />
  {/if}
  <p class="hint">
    The account has to be connected <strong>with Messenger</strong>, which Meta must approve the app for.
  </p>
{:else}
  <SecretField
    id="messages-token"
    label={trigger.service === "whatsapp" ? "Access token secret" : "Bot token secret"}
    value={trigger.tokenSecret}
    onchange={(value) => update({ tokenSecret: value })}
  />
  {#if trigger.service === "telegram"}
    <p class="hint">
      Create a bot by messaging <code>@BotFather</code> on Telegram, and enter the token it gives you here.
    </p>
  {:else if trigger.service === "viber"}
    <p class="hint">
      The bot's token is on <code>partners.viber.com</code>. The bot then sends its messages here, and no longer to
      another program.
    </p>
  {:else}
    <TextField
      id="messages-number"
      label="Phone number id"
      class="mono"
      placeholder="106540352242922"
      value={trigger.phoneNumberId}
      onchange={(value) => update({ phoneNumberId: value })}
    />
    <SecretField
      id="messages-app-secret"
      label="Meta app secret"
      value={trigger.appSecret}
      onchange={(value) => update({ appSecret: value })}
    />
    <p class="hint">
      The Meta app's secret is under <strong>App settings › Basic</strong>. Meta signs each message with the app's
      secret.
    </p>
  {/if}
{/if}
