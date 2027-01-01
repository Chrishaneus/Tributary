<script lang="ts">
  import TextField from "#lib/components/controls/TextField.svelte";
  import Choice from "#lib/components/controls/Choice.svelte";
  import { Label } from "#lib/components/ui/label/index.js";
  import type { MergeConfig } from "#lib/common/types";
  import { fieldId } from "#lib/components/inspector/fields/fields.ts";

  /** Settings fields of Merge nodes. */
  let {
    nodeId,
    config: merge,
    set,
  }: {
    nodeId: string;
    config: MergeConfig;
    set: (patch: Partial<MergeConfig>) => void;
  } = $props();

  const inputId = (field: string) => fieldId(nodeId, field);
</script>

<div class="row">
  <div class="field">
    <Label for={inputId("merge-mode")}>Combine as</Label>
    <Choice
      id={inputId("merge-mode")}
      value={merge.mode}
      options={[
        { value: "object", label: "JSON object, by input name" },
        { value: "list", label: "JSON list" },
        { value: "text", label: "Text" },
      ]}
      onchange={(value) => set({ mode: value })}
    />
  </div>
  {#if merge.mode === "text"}
    <TextField
      id={inputId("merge-separator")}
      label="Separator"
      fieldStyle="flex: 0 0 110px"
      value={merge.separator.replaceAll("\n", "\\n")}
      onchange={(value) => set({ separator: value.replaceAll("\\n", "\n") })}
    />
  {/if}
</div>
<p class="hint">
  Waits for every connected input. As a JSON object, each input appears under the name of the node it came from, so a
  Claude node can tell the parts apart; inputs that are JSON stay JSON. In the separator, <code>\n</code> means a new line.
</p>
