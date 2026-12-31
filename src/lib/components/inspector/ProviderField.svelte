<script lang="ts">
  import { loadProviders, providerOf, providers } from "#lib/client/state/model-list.svelte.ts";
  import Choice from "#lib/components/controls/Choice.svelte";
  import { Label } from "#lib/components/ui/label/index.js";

  /** Picks the provider a Claude, Classify or Agent node sends its requests to. */
  let {
    id,
    value,
    onchange,
  }: {
    id: string;
    value: string;
    onchange: (provider: string) => void;
  } = $props();

  loadProviders();

  const DEFAULT = "__default";
  const name = (p: { label: string; id: string }) => p.label || p.id;
  const options = $derived.by(() => {
    const fallback = providerOf("");
    const list = [
      { value: DEFAULT, label: `Default (${fallback ? name(fallback) : "automatic"})` },
      ...providers.list.map((p) => ({ value: p.id, label: name(p) })),
    ];
    // A provider that's been removed still shows, so it's clear what to fix.
    if (value && providers.loaded && !providers.list.some((p) => p.id === value)) {
      list.push({ value, label: `${value} (not set up)` });
    }

    return list;
  });
</script>

<div class="field">
  <Label for={id}>Provider</Label>
  <Choice {id} value={value || DEFAULT} {options} onchange={(v) => onchange(v === DEFAULT ? "" : v)} />
</div>
{#if providers.error}<p class="error-text">{providers.error}</p>{/if}
