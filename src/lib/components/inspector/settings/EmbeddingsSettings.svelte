<script lang="ts">
  import { api } from "#lib/client/api.ts";
  import { loadProviders, providers } from "#lib/client/state/model-list.svelte.ts";
  import Choice from "#lib/components/controls/Choice.svelte";
  import { fieldId, inputValue as value } from "#lib/components/inspector/fields.ts";
  import PlaceholderHelp from "#lib/components/inspector/PlaceholderHelp.svelte";
  import { Input } from "#lib/components/ui/input/index.js";
  import { Label } from "#lib/components/ui/label/index.js";
  import { Textarea } from "#lib/components/ui/textarea/index.js";
  import type { EmbeddingsConfig } from "#lib/common/types.ts";

  /** Settings fields of Embeddings nodes. */
  let {
    nodeId,
    config: em,
    set,
  }: {
    nodeId: string;
    config: EmbeddingsConfig;
    set: (patch: Partial<EmbeddingsConfig>) => void;
  } = $props();

  const inputId = (field: string) => fieldId(nodeId, field);

  loadProviders();

  const NONE = "__none";
  const usable = $derived(providers.list.filter((p) => p.features.embeddings));
  const chosen = $derived(providers.list.find((p) => p.id === em.provider));
  const options = $derived([
    { value: NONE, label: usable.length ? "Choose a provider" : "No provider makes embeddings" },
    ...usable.map((p) => ({ value: p.id, label: p.label || p.id })),
    ...(em.provider && !usable.some((p) => p.id === em.provider)
      ? [{ value: em.provider, label: `${em.provider} (${chosen ? "makes no embeddings" : "not set up"})` }]
      : []),
  ]);

  let suggestions = $state<string[]>([]);
  $effect(() => {
    const provider = em.provider;
    suggestions = [];
    if (!provider || !usable.some((p) => p.id === provider)) return;

    // Suggestions for a provider that's no longer chosen are ignored.
    let current = true;
    api
      .embeddingModels(provider)
      .then((r) => current && (suggestions = r.models))
      .catch(() => {});

    return () => (current = false);
  });

  const usualModel = $derived(chosen?.kind === "gemini" ? "gemini-embedding-001" : "text-embedding-3-small");
</script>

<div class="field">
  <Label for={inputId("em-provider")}>Provider</Label>
  <Choice
    id={inputId("em-provider")}
    value={em.provider || NONE}
    {options}
    onchange={(v) => set({ provider: v === NONE ? "" : v, model: "" })}
  />
</div>
{#if providers.loaded && !usable.length}
  <p class="hint">
    Add an OpenAI-compatible or Gemini provider under <strong>Settings › Providers</strong> first; Claude doesn't make embeddings.
  </p>
{/if}
<div class="field">
  <Label for={inputId("em-model")}>Model</Label>
  <Input
    id={inputId("em-model")}
    class="mono"
    list={inputId("em-models")}
    value={em.model}
    oninput={(e) => set({ model: value(e) })}
    placeholder={usualModel}
  />
  <datalist id={inputId("em-models")}>
    {#each suggestions as model (model)}<option value={model}></option>{/each}
  </datalist>
</div>
<div class="field">
  <Label for={inputId("em-query")}>Query</Label>
  <Textarea id={inputId("em-query")} rows={2} value={em.query} oninput={(e) => set({ query: value(e) })} />
</div>
<div class="field">
  <Label for={inputId("em-items")}>Items</Label>
  <Textarea id={inputId("em-items")} class="mono" rows={5} value={em.items} oninput={(e) => set({ items: value(e) })} />
</div>
<PlaceholderHelp />
<div class="row">
  <div class="field">
    <Label for={inputId("em-field")}>Field (for a list of objects)</Label>
    <Input id={inputId("em-field")} class="mono" value={em.field} oninput={(e) => set({ field: value(e) })} />
  </div>
  <div class="field" style="flex: 0 0 96px">
    <Label for={inputId("em-top")}>How many</Label>
    <Input
      id={inputId("em-top")}
      type="number"
      min="1"
      max="100"
      value={em.topK}
      oninput={(e) => set({ topK: Number(value(e)) })}
    />
  </div>
</div>
<p class="hint">
  Items are a JSON list (such as an RSS or Database node's output) or one per line. Outputs the closest items as a JSON
  list with their scores, from 1 (alike) down. Each run embeds the query and every item.
</p>
