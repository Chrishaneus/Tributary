<script lang="ts">
  import TextField from "#lib/components/controls/TextField.svelte";
  import Choice from "#lib/components/controls/Choice.svelte";
  import { Label } from "#lib/components/ui/label/index.js";
  import type { SplitConfig } from "#lib/common/types";
  import { fieldId } from "#lib/components/inspector/fields/fields.ts";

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
      onchange={(value) => set({ mode: value })}
    />
  </div>
  {#if split.mode === "separator"}
    <TextField
      id={inputId("separator")}
      label="Separator"
      fieldStyle="flex: 0 0 110px"
      value={split.separator}
      onchange={(value) => set({ separator: value })}
    />
  {/if}
</div>
<p class="hint">
  Outputs a JSON list. Blank items are dropped. Connect it to a node with "Run once per item" turned on to process each
  item.
</p>
