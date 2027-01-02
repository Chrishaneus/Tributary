<script lang="ts">
  import { onMount } from "svelte";
  import CardGroup from "#lib/components/editor/CardGroup.svelte";
  import { Button } from "#lib/components/ui/button/index.js";
  import { ClosedGroups } from "#lib/client/state";
  import type { Preset } from "#lib/common/types";

  let {
    presets,
    searching = false,
    onopen,
  }: {
    presets: Preset[];
    /** While a search is going, every category is open, so no match is hidden. */
    searching?: boolean;
    onopen: (preset: Preset) => void;
  } = $props();

  const categories = $derived([...new Set(presets.map((preset) => preset.category))]);
  const groups = new ClosedGroups("awa:closed-preset-categories");

  onMount(() => groups.load());
</script>

{#if presets.length > 0}
  <div class="section-title">Presets</div>
  <div class="card-groups">
    {#each categories as category (category)}
      {const inCategory = $derived(presets.filter((preset) => preset.category === category))}
      <CardGroup
        title={category}
        count={inCategory.length}
        counted="presets"
        titleClass="preset-category"
        class="presets"
        {groups}
        {searching}
      >
        {#each inCategory as preset (preset.id)}
          <Button
            variant="outline"
            class="preset h-auto w-full flex-col items-start gap-0.5 px-3 py-2 text-left font-normal whitespace-normal"
            onclick={() => onopen(preset)}
            title={preset.description}
          >
            <strong>{preset.name}</strong>
            <small>{preset.description}</small>
          </Button>
        {/each}
      </CardGroup>
    {/each}
  </div>
{/if}
