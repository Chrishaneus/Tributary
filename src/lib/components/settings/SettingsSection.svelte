<script lang="ts">
  import { settingsSearch } from "#lib/client/state";
  import type { Snippet } from "svelte";

  /** One section of the settings page, hidden while a search finds nothing in it. Its heading's id is `<id>-title`. */
  let {
    id,
    found,
    children,
  }: {
    id: string;
    found: boolean;
    children: Snippet;
  } = $props();

  $effect(() => {
    settingsSearch.found[id] = found;
  });
</script>

<section {id} class="settings-section" aria-labelledby={`${id}-title`} hidden={!found}>
  {@render children()}
</section>
