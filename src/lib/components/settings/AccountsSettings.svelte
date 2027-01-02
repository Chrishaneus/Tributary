<script lang="ts">
  import { api } from "#lib/client/api/endpoints.ts";
  import { searchSection } from "#lib/client/settings-search.ts";
  import {
    accounts,
    loadAccounts,
    settingsSearch,
  } from "#lib/client/state";
  import type { AccountProvider, AccountSummary } from "#lib/common/types";
  import SecretValue from "#lib/components/controls/SecretValue.svelte";
  import SettingsSection from "#lib/components/settings/SettingsSection.svelte";
  import { Button } from "#lib/components/ui/button/index.js";
  import { onDestroy } from "svelte";

  /** Connected social accounts: connect one through the network's sign-in page, or disconnect it. */

  loadAccounts();

  let messages = $state<
    Record<
      string,
      {
        ok: boolean;
        text: string;
      }
    >
  >({});
  let busy = $state<Record<string, boolean>>({});
  let destroyed = false;

  const shown = $derived(
    searchSection({
      query: settingsSearch.query,
      title: "Connected accounts",
      keywords: "social media networks Messenger Instagram sign in OAuth app ID secret redirect address",
      entries: accounts.providers,
      textOf: ({
        id,
        name,
        note,
        secrets,
      }) =>
        [
          name,
          note,
          ...secrets,
          ...accounts.list.filter((account) => account.provider === id).map((account) => account.name),
        ].join(" "),
    }),
  );

  onDestroy(() => (destroyed = true));

  const callback =
    typeof location === "undefined" ? "/api/accounts/callback" : `${location.origin}/api/accounts/callback`;

  const expiry = (
    at: number | undefined,
    refreshable: boolean,
  ) => {
    if (refreshable || !at) {
      return "";
    }

    const days = Math.round((at - Date.now()) / 86_400_000);

    return days < 0 ? "sign-in expired" : `sign-in lasts ${days} more day${days === 1 ? "" : "s"}`;
  };

  /**
   * Opens the network's sign-in page in a new tab (in the desktop app, the default browser) and waits for
   * the new account to show up.
   */
  async function connect(
    provider: AccountProvider,
    withOptional = false,
  ) {
    // Opened before the request, so the browser doesn't take it for an unwanted popup.
    const tab = window.open("", "_blank");
    if (tab) {
      tab.opener = null;
    }

    busy[provider] = true;
    const before = new Set(accounts.list.map((account) => account.key));
    try {
      const { url } = await api.connectAccount(provider, withOptional);
      if (tab) {
        tab.location.href = url;
      } else {
        window.open(url, "_blank", "noopener");
      }

      messages[provider] = { ok: true, text: "Finish signing in on the page that opened…" };

      for (let i = 0; i < 150 && !destroyed; i++) {
        await new Promise((resolve) => setTimeout(resolve, 2000));
        await loadAccounts();

        const added = accounts.list.find((account) => account.provider === provider && !before.has(account.key));
        if (added) {
          messages[provider] = { ok: true, text: `Connected ${added.name}.` };
          break;
        }
      }
    } catch (error) {
      tab?.close();
      messages[provider] = { ok: false, text: (error as Error).message };
    } finally {
      busy[provider] = false;
    }
  }

  async function disconnect({
    key,
    name,
    provider,
  }: AccountSummary) {
    if (!confirm(`Disconnect ${name}? Nodes that use it will fail until you connect it again.`)) {
      return;
    }

    delete messages[provider];
    try {
      await api.disconnectAccount(key);
      await loadAccounts();
    } catch (error) {
      messages[provider] = { ok: false, text: `Couldn't disconnect ${name}: ${(error as Error).message}` };
    }
  }
</script>

<SettingsSection id="accounts" found={shown.found}>
  <div class="settings-section-head">
    <div>
      <h2 id="accounts-title">Connected accounts</h2>
      <p class="hint">
        Accounts the social media nodes, Messenger and Teams act as. Each service needs an app you register with it:
        enter its ID and secret here, and register
        <code class="mcp-file">{callback}</code> as the app's redirect address. Tokens stay on this server.
      </p>
    </div>
  </div>
  {#if accounts.error}<p class="error-text" role="alert">{accounts.error}</p>{/if}
  {#if !accounts.loaded}
    <p class="hint">Loading…</p>
  {:else}
    <ul class="account-providers">
      {#each accounts.providers as provider (provider.id)}
        {const connected = $derived(accounts.list.filter((account) => account.provider === provider.id))}
        {const message = $derived(messages[provider.id])}
        <li hidden={!shown.entries.includes(provider)}>
          <div class="mcp-server-row">
            <div class="mcp-server-about">
              <div class="mcp-server-name">
                <span class="mcp-server-title">{provider.name}</span>
                {#if connected.length}<span class="badge signed-in">{connected.length} connected</span>{/if}
              </div>
              <p class="hint">{provider.note}</p>
              {#if !provider.configured}
                <p class="hint">Enter your app's ID and secret to connect.</p>
              {/if}
            </div>
            <div class="mcp-server-actions">
              <Button
                variant="outline"
                size="sm"
                disabled={!provider.configured || busy[provider.id]}
                onclick={() => connect(provider.id)}
                aria-label={`Connect an account on ${provider.name}`}
              >
                {busy[provider.id] ? "Connecting…" : "Connect"}
              </Button>
              {#if provider.optional}
                <Button
                  variant="outline"
                  size="sm"
                  disabled={!provider.configured || busy[provider.id]}
                  onclick={() => connect(provider.id, true)}
                  title="Asks for permissions only apps the network has approved get"
                >
                  Connect {provider.optional.label}
                </Button>
              {/if}
            </div>
          </div>
          {#if !provider.configured}
            <SecretValue variable={provider.secrets[0]} label={`${provider.name} app ID`} optional />
            <SecretValue variable={provider.secrets[1]} label={`${provider.name} app secret`} optional />
          {/if}
          {#if message}
            <p class={message.ok ? "hint" : "error-text"} role="status">{message.text}</p>
          {/if}
          {#each connected as account (account.key)}
            <div class="mcp-server-row account-row">
              <div class="mcp-server-about">
                <span class="mcp-server-title">{account.name}</span>
                {#if account.pages?.length}
                  <span class="hint">
                    Pages: {account.pages
                      .map((page) =>
                        page.instagram ? `${page.name} (Instagram @${page.instagram.username})` : page.name,
                      )
                      .join(", ")}
                  </span>
                {/if}
                {#if expiry(account.expiresAt, account.refreshable)}
                  <span class="hint">{expiry(account.expiresAt, account.refreshable)}</span>
                {/if}
              </div>
              <div class="mcp-server-actions">
                <Button
                  variant="outline"
                  size="sm"
                  onclick={() => disconnect(account)}
                  aria-label={`Disconnect ${account.name}`}
                >
                  Disconnect
                </Button>
              </div>
            </div>
          {/each}
        </li>
      {/each}
    </ul>
  {/if}
</SettingsSection>
