<script lang="ts">
  import TextareaField from "#lib/components/controls/TextareaField.svelte";
  import ModelField from "#lib/components/inspector/ModelField.svelte";
  import { effectiveModel, modelInfo, providerOf } from "#lib/client/state/model-list.svelte.ts";
  import ProviderField from "#lib/components/inspector/ProviderField.svelte";
  import { effortOptions } from "#lib/common/models.ts";
  import Choice from "#lib/components/controls/Choice.svelte";
  import PlaceholderHelp from "#lib/components/inspector/PlaceholderHelp.svelte";
  import { Label } from "#lib/components/ui/label/index.js";
  import { Textarea } from "#lib/components/ui/textarea/index.js";
  import type { ClassifyConfig } from "#lib/common/types.ts";
  import { fieldId, inputValue as value } from "#lib/components/inspector/fields.ts";

  /** Settings fields of Classify nodes. */
  let {
    nodeId,
    config,
    set,
  }: {
    nodeId: string;
    config: ClassifyConfig;
    set: (patch: Partial<ClassifyConfig>) => void;
  } = $props();

  const inputId = (field: string) => fieldId(nodeId, field);

  // What the model the node runs with supports.
  const info = $derived(modelInfo(effectiveModel(config.model, config.provider), config.provider));
  // What the node's provider offers; Claude's own settings are hidden where it doesn't.
  const features = $derived(providerOf(config.provider)?.features);
</script>

<ProviderField
  id={inputId("provider")}
  value={config.provider}
  onchange={(provider) =>
    set({
      provider,
      model: "",
      fallbackModel: "",
    })}
/>
<ModelField
  id={inputId("model")}
  provider={config.provider}
  value={config.model}
  onchange={(model) => set({ model })}
/>
<ModelField
  id={inputId("fallback-model")}
  provider={config.provider}
  label="Fallback model"
  value={config.fallbackModel}
  emptyLabel="None"
  onchange={(fallbackModel) => set({ fallbackModel })}
/>
<p class="hint">Tried when the model is overloaded or no longer offered, after any retries.</p>
<TextareaField
  id={inputId("text")}
  label="Text to classify"
  class="mono"
  rows={3}
  value={config.text}
  onchange={(value) => set({ text: value })}
>
  <PlaceholderHelp />
</TextareaField>
<div class="field">
  <Label for={inputId("categories")}>Categories, one per line</Label>
  <Textarea
    id={inputId("categories")}
    class="mono"
    rows={Math.max(3, config.categories.length + 1)}
    value={config.categories.join("\n")}
    oninput={(event) =>
      set({
        categories: value(event)
          .split("\n")
          .filter((line, i, all) => line.trim() || i < all.length - 1),
      })}
  />
</div>
<TextareaField
  id={inputId("instructions")}
  label="Instructions"
  class="mono"
  rows={3}
  placeholder="Optional: what each category means, or how to decide between them"
  value={config.instructions}
  onchange={(value) => set({ instructions: value })}
/>
{#if features?.effort !== false}
  <div class="field">
    <Label for={inputId("effort")}>Effort</Label>
    <Choice
      id={inputId("effort")}
      value={config.effort}
      options={effortOptions(info, config.effort)}
      onchange={(value) => set({ effort: value })}
    />
  </div>
{/if}
<p class="hint">
  Each category gets its own branch on the node, plus an <code>other</code> branch when none fits. The input passes through
  unchanged; the chosen category and Claude's reason are in the node's result.
</p>
