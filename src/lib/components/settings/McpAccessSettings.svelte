<script lang="ts">
  import { matches } from "#lib/client/settings-search.ts";
  import {
    deleteSecret,
    loadSecrets,
    saveSecret,
    secrets,
    settingsSearch,
  } from "#lib/client/state";
  import SettingsSection from "#lib/components/settings/SettingsSection.svelte";
  import { Button } from "#lib/components/ui/button/index.js";
  import { MCP_TOKEN_VARIABLE } from "#lib/common/constants";

  /** The token with which MCP clients run workflows: make one, which also turns access on, or take it away. */

  loadSecrets();

  /** The token that was just made, which is only shown now. */
  let made = $state("");
  let error = $state("");

  const token = $derived(secrets.secrets.find(({ variable }) => variable === MCP_TOKEN_VARIABLE));

  async function make() {
    if (
      token &&
      !confirm("Make a new token? Clients with the old one can't connect until you give them the new one.")
    ) {
      return;
    }

    const bytes = crypto.getRandomValues(new Uint8Array(32));
    const next = [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");

    error = "";
    try {
      await saveSecret(MCP_TOKEN_VARIABLE, next);
      made = next;
    } catch (failure) {
      error = (failure as Error).message;
    }
  }

  async function turnOff() {
    if (!confirm("Turn off access? MCP clients can't run workflows until you make a new token.")) {
      return;
    }

    error = "";
    try {
      await deleteSecret(MCP_TOKEN_VARIABLE);
      made = "";
    } catch (failure) {
      error = (failure as Error).message;
    }
  }
</script>

<SettingsSection
  id="mcp-serve"
  found={matches(
    settingsSearch.query,
    "Running workflows from MCP clients Access for clients MCP_TOKEN token Claude Code Claude Desktop",
  ) || Boolean(made)}
>
  <div class="settings-section-head">
    <div>
      <h2 id="mcp-serve-title">Running workflows from MCP clients</h2>
      {#if token}
        <p class="hint">
          On: MCP clients with {#if token.source === "environment"}<code>MCP_TOKEN</code> from the environment{:else}the
            token{/if} can run the workflows you offer under <strong>MCP</strong> in a saved workflow's side panel, at
          <code>/mcp</code>.
        </p>
      {:else if secrets.loaded}
        <p class="hint">Off. Make a token to offer workflows to MCP clients such as Claude Code.</p>
      {/if}
    </div>
    {#if secrets.loaded && secrets.canEdit && token?.source !== "environment"}
      <div class="mcp-server-actions">
        {#if token}<Button variant="outline" size="sm" onclick={turnOff}>Turn off</Button>{/if}
        <Button variant="outline" size="sm" onclick={make}>{token ? "Make a new token" : "Make a token"}</Button>
      </div>
    {/if}
  </div>
  {#if error}<p class="error-text" role="alert">{error}</p>{/if}
  {#if made}
    <div role="status">
      <p class="hint">Copy the token now: it isn't shown again.</p>
      <div class="secret-value">
        <code class="break-all">{made}</code>
        <Button size="sm" variant="outline" onclick={() => navigator.clipboard.writeText(made)}>Copy token</Button>
      </div>
    </div>
  {/if}
</SettingsSection>
