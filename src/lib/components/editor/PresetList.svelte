<script lang="ts">
  import { Button } from "#lib/components/ui/button/index.js";
  import type { Preset } from "#lib/shared/types.ts";

  let { presets, onopen }: { presets: Preset[]; onopen: (preset: Preset) => void } = $props();

  const categories = $derived([...new Set(presets.map((p) => p.category))]);
</script>

{#if presets.length > 0}
  <div class="section-title">Presets</div>
  <div class="presets">
    {#each categories as category (category)}
      <div>
        <div class="preset-category">{category}</div>
        {#each presets.filter((p) => p.category === category) as preset (preset.id)}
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
      </div>
    {/each}
  </div>
{/if}
