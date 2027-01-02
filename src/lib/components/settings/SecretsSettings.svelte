<script lang="ts">
  import { searchSection } from "#lib/client/settings-search.ts";
  import {
    deleteSecret,
    loadSecrets,
    saveSecret,
    secrets,
    settingsSearch,
  } from "#lib/client/state";
  import {
    CLAUDE_KEY_VARIABLE,
    MCP_TOKEN_VARIABLE,
    SECRET_NAME,
    SECRET_PREFIX,
  } from "#lib/common/constants";
  import SecretValue from "#lib/components/controls/SecretValue.svelte";
  import TextField from "#lib/components/controls/TextField.svelte";
  import SettingsSection from "#lib/components/settings/SettingsSection.svelte";
  import { Button } from "#lib/components/ui/button/index.js";

  /** Every secret that's set: add, replace or delete one. Values go to the server and never come back. */

  loadSecrets();

  let adding = $state(false);
  let name = $state("");
  let value = $state("");
  let error = $state("");

  // SECRET_GITHUB_TOKEN, as in .env, means the same.
  const plainName = $derived(name.trim().replace(new RegExp(`^${SECRET_PREFIX}`), ""));
  const exists = $derived(secrets.secrets.some((secret) => secret.variable === SECRET_PREFIX + plainName));
  const problem = $derived.by(() => {
    if (plainName && !SECRET_NAME.test(plainName)) {
      return "A name may only contain letters, digits and _.";
    }

    return exists ? `${plainName} is set already: replace it in the list.` : "";
  });

  /** The app's own, which have no prefix. */
  const OWN_NAMES: Partial<Record<string, string>> = {
    [CLAUDE_KEY_VARIABLE]: "Claude API key",
    [MCP_TOKEN_VARIABLE]: "MCP token",
  };

  /** What nodes call it: without the prefix. */
  const shownName = (variable: string) => OWN_NAMES[variable] ?? variable.slice(SECRET_PREFIX.length);

  const found = $derived(
    searchSection({
      query: settingsSearch.query,
      title: "Secrets",
      keywords: "tokens keys passwords credentials environment .env",
      entries: secrets.secrets,
      textOf: ({ variable }) => `${variable} ${shownName(variable)}`,
    }),
  );
  /** The form for a new one stays while searching. */
  const shown = $derived({
    ...found,
    found: found.found || adding,
  });

  function close() {
    adding = false;
    name = "";
    value = "";
    error = "";
  }

  async function add() {
    try {
      await saveSecret(SECRET_PREFIX + plainName, value);
      close();
    } catch (failure) {
      error = (failure as Error).message;
    }
  }

  async function remove(variable: string) {
    if (!confirm(`Delete ${shownName(variable)}? Nodes that use it will fail until you enter it again.`)) {
      return;
    }

    try {
      await deleteSecret(variable);
    } catch (failure) {
      error = (failure as Error).message;
    }
  }
</script>

<SettingsSection id="secrets" found={shown.found}>
  <div class="settings-section-head">
    <div>
      <h2 id="secrets-title">Secrets</h2>
      <p class="hint">
        Tokens, keys and passwords that nodes use by name, such as <code>GITHUB_TOKEN</code>. A value can be replaced
        but not shown again. They're kept in <code class="mcp-file">{secrets.file || "secrets.json"}</code>, which only
        your user can read{secrets.isEncrypted
          ? ", encrypted with your system's keychain"
          : "; the file isn't encrypted"}. Values in the environment or <code>.env</code> (as
        <code>SECRET_GITHUB_TOKEN</code>) work too, and win.
      </p>
    </div>
    {#if !adding && secrets.canEdit}
      <Button onclick={() => (adding = true)}>Add a secret</Button>
    {/if}
  </div>
  {#if secrets.error || (error && !adding)}
    <p class="error-text" role="alert">{error || secrets.error}</p>
  {/if}
  {#if secrets.loaded && !secrets.canEdit}
    <p class="hint settings-note">
      To change secrets, open the app on the machine it runs on, at a localhost address, or set <code>
        APP_PASSWORD
      </code>.
    </p>
  {/if}

  {#if adding}
    <form class="mcp-server-form" onsubmit={(event) => (event.preventDefault(), add())} aria-label="New secret">
      <h3>Add a secret</h3>
      <div class="row">
        <TextField id="secret-name" label="Name" class="mono" placeholder="GITHUB_TOKEN" bind:value={name} />
        <TextField id="secret-value" label="Value" type="password" autocomplete="off" bind:value />
      </div>
      {#if problem}<p class="error-text">{problem}</p>{/if}
      {#if error}<p class="error-text" role="alert">{error}</p>{/if}
      <div class="mcp-form-actions">
        <Button type="button" variant="outline" size="sm" onclick={close}>Cancel</Button>
        <Button type="submit" size="sm" disabled={!plainName || !value.trim() || Boolean(problem)}>Save</Button>
      </div>
    </form>
  {/if}

  {#if shown.entries.length}
    <ul class="secret-list">
      {#each secrets.secrets as { variable, source, shadowed } (variable)}
        <li hidden={!shown.entries.some((entry) => entry.variable === variable)}>
          <span class="mcp-server-title mono">{shownName(variable)}</span>
          <SecretValue {variable} />
          {#if secrets.canEdit && (source === "app" || shadowed)}
            <Button
              variant="outline"
              size="sm"
              aria-label={shadowed
                ? `Delete the unused copy of ${shownName(variable)}`
                : `Delete ${shownName(variable)}`}
              title={shadowed ? "Also saved in the app, where it isn't used" : undefined}
              onclick={() => remove(variable)}
            >
              {shadowed ? "Delete the unused copy" : "Delete"}
            </Button>
          {/if}
        </li>
      {/each}
    </ul>
  {:else if secrets.loaded && !secrets.secrets.length && !adding}
    <p class="hint">No secrets are set yet.</p>
  {/if}
</SettingsSection>
