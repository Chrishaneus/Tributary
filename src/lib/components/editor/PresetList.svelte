<script lang="ts">
  import ChevronRight from "@lucide/svelte/icons/chevron-right";
  import { onMount } from "svelte";
  import * as Collapsible from "#lib/components/ui/collapsible/index.js";
  import { Button } from "#lib/components/ui/button/index.js";
  import type { Preset } from "#lib/common/types.ts";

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

  // Categories are open unless closed; the closed ones are remembered in this browser. They're read
  // after the first render, so the server-rendered page and the browser agree.
  const CLOSED_KEY = "awa:closed-preset-categories";
  let closed = $state<string[]>([]);

  onMount(() => {
    try {
      const saved: unknown = JSON.parse(localStorage.getItem(CLOSED_KEY) ?? "[]");
      if (Array.isArray(saved)) {
        closed = saved.filter((category): category is string => typeof category === "string");
      }
    } catch {
      // Storage can be blocked or hold something else; every category open is a fine default.
    }
  });

  function setOpen(
    category: string,
    open: boolean,
  ) {
    // Opening or closing during a search doesn't change what's remembered.
    if (searching) {
      return;
    }

    closed = open ? closed.filter((name) => name !== category) : [...closed, category];

    try {
      localStorage.setItem(CLOSED_KEY, JSON.stringify(closed));
    } catch {
      // Not remembering is harmless.
    }
  }
</script>

{#if presets.length > 0}
  <div class="section-title">Presets</div>
  <div class="presets">
    {#each categories as category (category)}
      {@const inCategory = presets.filter((preset) => preset.category === category)}
      <Collapsible.Root bind:open={() => searching || !closed.includes(category), (open) => setOpen(category, open)}>
        <Collapsible.Trigger class="collapsible-trigger preset-category">
          <ChevronRight class="chevron size-3.5" />{category}
          <span class="preset-count" aria-label="{inCategory.length} presets">{inCategory.length}</span>
        </Collapsible.Trigger>
        <Collapsible.Content class="preset-category-items">
          {#each inCategory as preset (preset.id)}
            <Button
              variant="outline"
              class="preset h-auto w-full flex-col items-start gap-0.5 whitespace-normal py-2 text-left font-normal"
              onclick={() => onopen(preset)}
              title={preset.description}
            >
              <strong>{preset.name}</strong>
              <small>{preset.description}</small>
            </Button>
          {/each}
        </Collapsible.Content>
      </Collapsible.Root>
    {/each}
  </div>
{/if}
