<script lang="ts">
  import type { Preset } from "../../shared/types";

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
          <button class="preset" onclick={() => onopen(preset)} title={preset.description}>
            <strong>{preset.name}</strong>
            <small>{preset.description}</small>
          </button>
        {/each}
      </div>
    {/each}
  </div>
{/if}
