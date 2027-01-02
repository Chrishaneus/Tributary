<script lang="ts">
  import {
    appSettings,
    loadAppSettings,
    saveAppSettings,
  } from "#lib/client/state";
  import type { AppSettingName } from "#lib/common/types";
  import { Button } from "#lib/components/ui/button/index.js";
  import type { Snippet } from "svelte";

  /** A form for some of the app's own settings. Those that the environment sets are shown but can't be changed. */
  let {
    label,
    names,
    fields,
  }: {
    label: string;
    names: AppSettingName[];
    /** The inputs: what's typed so far by setting, and whether one can't be changed. */
    fields: Snippet<[draft: Record<string, string>, isFixed: (name: AppSettingName) => boolean]>;
  } = $props();

  void loadAppSettings();

  let draft = $state<Record<string, string>>();
  let error = $state("");
  let isSaved = $state(false);

  const settings = $derived(appSettings.settings);
  const isFixed = (name: AppSettingName) => !appSettings.canEdit || Boolean(settings?.[name].isFixed);
  const fixedNames = $derived(names.filter((name) => settings?.[name].isFixed));
  const changed = $derived(names.filter((name) => draft && settings && draft[name] !== settings[name].value));

  const current = () => Object.fromEntries(names.map((name) => [name, settings?.[name].value ?? ""]));

  // Once they're loaded; typing isn't replaced by loading them again.
  $effect(() => {
    if (settings) {
      draft ??= current();
    }
  });

  async function save(event: SubmitEvent) {
    event.preventDefault();
    error = "";
    try {
      await saveAppSettings(Object.fromEntries(changed.map((name) => [name, draft![name]])));
      draft = current();
      isSaved = true;
    } catch (failure) {
      error = (failure as Error).message;
    }
  }
</script>

{#if appSettings.error}<p class="error-text" role="alert">{appSettings.error}</p>{/if}
{#if draft}
  <form class="app-settings" aria-label={label} onsubmit={save} oninput={() => (isSaved = false)}>
    {@render fields(draft, isFixed)}
    {#if fixedNames.length}
      <p class="hint">
        <code>{fixedNames.join(", ")}</code>
        {fixedNames.length > 1 ? "are" : "is"} set in the environment or <code>.env</code>, which wins. Change
        {fixedNames.length > 1 ? "them" : "it"} there.
      </p>
    {/if}
    {#if error}<p class="error-text" role="alert">{error}</p>{/if}
    {#if appSettings.canEdit && fixedNames.length < names.length}
      <div class="mcp-form-actions">
        {#if isSaved && !changed.length}<span class="hint" role="status">Saved.</span>{/if}
        <Button type="submit" size="sm" disabled={!changed.length}>Save</Button>
      </div>
    {/if}
  </form>
{/if}
