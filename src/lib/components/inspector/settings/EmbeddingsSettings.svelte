<script lang="ts">
  import TextField from "#lib/components/controls/TextField.svelte";
  import TextareaField from "#lib/components/controls/TextareaField.svelte";
  import NumberField from "#lib/components/controls/NumberField.svelte";
  import { api } from "#lib/client/api.ts";
  import { loadProviders, providers } from "#lib/client/state/model-list.svelte.ts";
  import Choice from "#lib/components/controls/Choice.svelte";
  import { fieldId } from "#lib/components/inspector/fields.ts";
  import PlaceholderHelp from "#lib/components/inspector/PlaceholderHelp.svelte";
  import { Label } from "#lib/components/ui/label/index.js";
  import type { EmbeddingsConfig } from "#lib/common/types.ts";

  /** Settings fields of Embeddings nodes. */
  let {
    nodeId,
    config,
    set,
  }: {
    nodeId: string;
    config: EmbeddingsConfig;
    set: (patch: Partial<EmbeddingsConfig>) => void;
  } = $props();

  const inputId = (field: string) => fieldId(nodeId, field);

  loadProviders();

  const NONE = "__none";
  const usable = $derived(providers.list.filter((provider) => provider.features.embeddings));
  const chosen = $derived(providers.list.find((provider) => provider.id === config.provider));
  const options = $derived([
    { value: NONE, label: usable.length ? "Choose a provider" : "No provider makes embeddings" },
    ...usable.map((provider) => ({ value: provider.id, label: provider.label || provider.id })),
    ...(config.provider && !usable.some((provider) => provider.id === config.provider)
      ? [{ value: config.provider, label: `${config.provider} (${chosen ? "makes no embeddings" : "not set up"})` }]
      : []),
  ]);

  let suggestions = $state<string[]>([]);

  $effect(() => {
    const provider = config.provider;

    suggestions = [];
    if (!provider || !usable.some((candidate) => candidate.id === provider)) {
      return;
    }

    // Suggestions for a provider that's no longer chosen are ignored.
    let current = true;

    api
      .embeddingModels(provider)
      .then((response) => current && (suggestions = response.models))
      .catch(() => {});

    return () => (current = false);
  });

  const usualModel = $derived(chosen?.kind === "gemini" ? "gemini-embedding-001" : "text-embedding-3-small");
</script>

<div class="field">
  <Label for={inputId("em-provider")}>Provider</Label>
  <Choice
    id={inputId("em-provider")}
    value={config.provider || NONE}
    {options}
    onchange={(value) =>
      set({
        provider: value === NONE ? "" : value,
        model: "",
      })}
  />
</div>
{#if providers.loaded && !usable.length}
  <p class="hint">
    Add an OpenAI-compatible or Gemini provider under <strong>Settings › Providers</strong> first; Claude doesn't make embeddings.
  </p>
{/if}
<TextField
  id={inputId("em-model")}
  label="Model"
  class="mono"
  list={inputId("em-models")}
  placeholder={usualModel}
  value={config.model}
  onchange={(value) => set({ model: value })}
>
  <datalist id={inputId("em-models")}>
    {#each suggestions as model (model)}<option value={model}></option>{/each}
  </datalist>
</TextField>
<TextareaField
  id={inputId("em-query")}
  label="Query"
  rows={2}
  value={config.query}
  onchange={(value) => set({ query: value })}
/>
<TextareaField
  id={inputId("em-items")}
  label="Items"
  class="mono"
  rows={5}
  value={config.items}
  onchange={(value) => set({ items: value })}
/>
<PlaceholderHelp />
<div class="row">
  <TextField
    id={inputId("em-field")}
    label="Field (for a list of objects)"
    class="mono"
    value={config.field}
    onchange={(value) => set({ field: value })}
  />
  <NumberField
    id={inputId("em-top")}
    label="How many"
    min="1"
    max="100"
    fieldStyle="flex: 0 0 96px"
    value={config.topK}
    onchange={(value) => set({ topK: value })}
  />
</div>
<p class="hint">
  Items are a JSON list (such as an RSS or Database node's output) or one per line. Outputs the closest items as a JSON
  list with their scores, from 1 (alike) down. Each run embeds the query and every item.
</p>
