<script lang="ts">
  import Choice from "#lib/components/controls/Choice.svelte";
  import { Input } from "#lib/components/ui/input/index.js";
  import { Label } from "#lib/components/ui/label/index.js";
  import type { SplitConfig } from "#lib/common/types.ts";
  import { fieldId, inputValue as value } from "#lib/components/inspector/fields.ts";

  /** Settings fields of Split nodes. */
  let {
    nodeId,
    config: split,
    set,
  }: {
    nodeId: string;
    config: SplitConfig;
    set: (patch: Partial<SplitConfig>) => void;
  } = $props();

  const inputId = (field: string) => fieldId(nodeId, field);
</script>

<div class="row">
  <div class="field">
    <Label for={inputId("split-mode")}>Split the input</Label>
    <Choice
      id={inputId("split-mode")}
      value={split.mode}
      options={[
        { value: "lines", label: "into lines" },
        { value: "separator", label: "on a separator" },
        { value: "json", label: "from a JSON list" },
      ]}
      onchange={(v) => set({ mode: v })}
    />
  </div>
  {#if split.mode === "separator"}
    <div class="field" style="flex: 0 0 110px">
      <Label for={inputId("separator")}>Separator</Label>
      <Input id={inputId("separator")} value={split.separator} oninput={(e) => set({ separator: value(e) })} />
    </div>
  {/if}
</div>
<p class="hint">
  Outputs a JSON list. Blank items are dropped. Connect it to a node with "Run once per item" turned on to process each
  item.
</p>
