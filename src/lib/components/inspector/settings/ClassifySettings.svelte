<script lang="ts">
  import { loadModels, modelList } from "#lib/client/state/model-list.svelte.ts";
  import Choice from "#lib/components/controls/Choice.svelte";
  import PlaceholderHelp from "#lib/components/inspector/PlaceholderHelp.svelte";
  import { Input } from "#lib/components/ui/input/index.js";
  import { Label } from "#lib/components/ui/label/index.js";
  import { Textarea } from "#lib/components/ui/textarea/index.js";
  import type { ClassifyConfig, Effort } from "#lib/common/types.ts";
  import { fieldId, inputValue as value } from "#lib/components/inspector/fields.ts";

  /** Settings fields of Classify nodes. */
  let {
    nodeId,
    config: cls,
    set,
  }: { nodeId: string; config: ClassifyConfig; set: (patch: Partial<ClassifyConfig>) => void } = $props();

  const fid = (field: string) => fieldId(nodeId, field);

  const EFFORTS: Effort[] = ["low", "medium", "high", "xhigh", "max"];
  const CUSTOM = "__custom";

  loadModels();

  /** Tracks "Other model id…" separately so an empty custom id doesn't snap back to a listed model. */
  let customModel = $state(false);
  const showCustomModel = $derived(customModel || !modelList.models.some((m) => m.id === cls.model));
  const modelOptions = $derived([
    ...modelList.models.map((m) => ({ value: m.id, label: m.label })),
    { value: CUSTOM, label: "Other model id…" },
  ]);
</script>

<div class="field">
  <Label for={fid("model")}>Model</Label>
  <Choice
    id={fid("model")}
    value={showCustomModel ? CUSTOM : cls.model}
    options={modelOptions}
    onchange={(v) => {
      customModel = v === CUSTOM;
      set({ model: customModel ? "" : v });
    }}
  />
</div>
{#if showCustomModel}
  <div class="field">
    <Label for={fid("model-id")}>Model id</Label>
    <Input id={fid("model-id")} value={cls.model} oninput={(e) => set({ model: value(e) })} placeholder="claude-…" />
  </div>
{/if}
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
<div class="field">
  <Label for={fid("effort")}>Effort</Label>
  <Choice
    id={fid("effort")}
    value={cls.effort}
    options={EFFORTS.map((e) => ({ value: e, label: e }))}
    onchange={(v) => set({ effort: v })}
  />
</div>
<p class="hint">
  Each category gets its own branch on the node, plus an <code>other</code> branch when none fits. The input passes through
  unchanged; the chosen category and Claude's reason are in the node's result.
</p>
