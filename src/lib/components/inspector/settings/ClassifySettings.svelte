<script lang="ts">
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
    config: cls,
    set,
  }: { nodeId: string; config: ClassifyConfig; set: (patch: Partial<ClassifyConfig>) => void } = $props();

  const fid = (field: string) => fieldId(nodeId, field);

  // What the model the node runs with supports.
  const info = $derived(modelInfo(effectiveModel(cls.model, cls.provider), cls.provider));
  // What the node's provider offers; Claude's own settings are hidden where it doesn't.
  const features = $derived(providerOf(cls.provider)?.features);
</script>

<ProviderField
  id={fid("provider")}
  value={cls.provider}
  onchange={(provider) => set({ provider, model: "", fallbackModel: "" })}
/>
<ModelField id={fid("model")} provider={cls.provider} value={cls.model} onchange={(model) => set({ model })} />
<ModelField
  id={fid("fallback-model")}
  provider={cls.provider}
  label="Fallback model"
  value={cls.fallbackModel}
  emptyLabel="None"
  onchange={(fallbackModel) => set({ fallbackModel })}
/>
<p class="hint">Tried when the model is overloaded or no longer offered, after any retries.</p>
<div class="field">
  <Label for={fid("text")}>Text to classify</Label>
  <Textarea id={fid("text")} class="mono" rows={3} value={cls.text} oninput={(e) => set({ text: value(e) })} />
  <PlaceholderHelp />
</div>
<div class="field">
  <Label for={fid("categories")}>Categories, one per line</Label>
  <Textarea
    id={fid("categories")}
    class="mono"
    rows={Math.max(3, cls.categories.length + 1)}
    value={cls.categories.join("\n")}
    oninput={(e) =>
      set({
        categories: value(e)
          .split("\n")
          .filter((line, i, all) => line.trim() || i < all.length - 1),
      })}
  />
</div>
<div class="field">
  <Label for={fid("instructions")}>Instructions</Label>
  <Textarea
    id={fid("instructions")}
    class="mono"
    rows={3}
    value={cls.instructions}
    oninput={(e) => set({ instructions: value(e) })}
    placeholder="Optional: what each category means, or how to decide between them"
  />
</div>
{#if features?.effort !== false}
  <div class="field">
    <Label for={fid("effort")}>Effort</Label>
    <Choice
      id={fid("effort")}
      value={cls.effort}
      options={effortOptions(info, cls.effort)}
      onchange={(v) => set({ effort: v })}
    />
  </div>
{/if}
<p class="hint">
  Each category gets its own branch on the node, plus an <code>other</code> branch when none fits. The input passes through
  unchanged; the chosen category and Claude's reason are in the node's result.
</p>
