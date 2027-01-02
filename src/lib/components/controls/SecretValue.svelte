<script lang="ts">
  import {
    loadSecrets,
    saveSecret,
    secrets,
  } from "#lib/client/state";
  import { Button } from "#lib/components/ui/button/index.js";
  import { Input } from "#lib/components/ui/input/index.js";

  /** Whether a secret is set, and a field to enter or replace its value, which is never shown again. */
  let {
    variable,
    label = "",
    optional = false,
  }: {
    /** Such as SECRET_GITHUB_TOKEN. */
    variable: string;
    /** What it is, when no field beside it says so. */
    label?: string;
    /** Whether things work without it, so that a missing one is nothing to look into. */
    optional?: boolean;
  } = $props();

  loadSecrets();

  const secret = $derived(secrets.secrets.find((entry) => entry.variable === variable));
  let editing = $state(false);
  let value = $state("");
  let busy = $state(false);
  let error = $state("");

  const status = $derived.by(() => {
    if (!secret) {
      return "Not set yet.";
    }

    return secret.source === "app" ? "Saved in the app." : "Set in the environment or .env.";
  });

  function close() {
    editing = false;
    value = "";
    error = "";
  }

  async function save() {
    busy = true;
    try {
      await saveSecret(variable, value);
      close();
    } catch (failure) {
      error = (failure as Error).message;
    } finally {
      busy = false;
    }
  }

  // Not a form: it can sit inside one, which Enter would send.
  function onkeydown(event: KeyboardEvent) {
    if (event.key === "Enter") {
      event.preventDefault();
      void save();
    } else if (event.key === "Escape") {
      event.stopPropagation();
      close();
    }
  }
</script>

{#if secrets.loaded}
  <div class="secret-value">
    {#if editing}
      <Input
        type="password"
        autocomplete="off"
        autofocus
        aria-label={`Value of ${label || variable}`}
        placeholder={label || "Paste the value"}
        bind:value
        {onkeydown}
      />
      <Button type="button" size="sm" disabled={busy || !value.trim()} onclick={save}>Save</Button>
      <Button type="button" size="sm" variant="outline" onclick={close}>Cancel</Button>
    {:else}
      <span class={["secret-status", { set: secret || optional }]}>
        {#if label}<strong>{label}:</strong>{/if}
        {status}
      </span>
      {#if secrets.canEdit && secret?.source !== "environment"}
        <Button
          type="button"
          size="sm"
          variant="outline"
          aria-label={`${secret ? "Replace" : "Enter value:"} ${label || variable}`}
          onclick={() => (editing = true)}
        >
          {secret ? "Replace" : "Enter value"}
        </Button>
      {/if}
    {/if}
  </div>
  {#if error}<p class="hint error-text" role="alert">{error}</p>{/if}
{/if}
