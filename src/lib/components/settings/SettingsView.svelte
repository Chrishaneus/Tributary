<script lang="ts">
  import ArrowLeft from "@lucide/svelte/icons/arrow-left";
  import AccountsSettings from "#lib/components/settings/AccountsSettings.svelte";
  import McpServersSettings from "#lib/components/settings/McpServersSettings.svelte";
  import ProvidersSettings from "#lib/components/settings/ProvidersSettings.svelte";
  import RepositoriesSettings from "#lib/components/settings/RepositoriesSettings.svelte";
  import SecretsSettings from "#lib/components/settings/SecretsSettings.svelte";
  import { Button } from "#lib/components/ui/button/index.js";

  /**
   * The settings page. Over the editor it closes with onclose (going back in history); at /settings on
   * its own it links back to the editor.
   */
  let { onclose }: { onclose?: () => void } = $props();
</script>

<div class="settings-page">
  <header class="settings-top">
    {#if onclose}
      <Button variant="outline" size="sm" onclick={onclose}><ArrowLeft /> Back to the editor</Button>
    {:else}
      <Button variant="outline" size="sm" href="/"><ArrowLeft /> Back to the editor</Button>
    {/if}
    <div class="brand"><span class="brand-mark">✦</span> Tributary</div>
  </header>
  <main class="settings-body">
    <h1>Settings</h1>
    <ProvidersSettings />
    <McpServersSettings />
    <RepositoriesSettings />
    <AccountsSettings />
    <SecretsSettings />
  </main>
</div>
