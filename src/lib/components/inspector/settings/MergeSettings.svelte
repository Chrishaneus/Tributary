<script lang="ts">
  import Choice from "#lib/components/controls/Choice.svelte";
  import { Input } from "#lib/components/ui/input/index.js";
  import { Label } from "#lib/components/ui/label/index.js";
  import type { MergeConfig } from "#lib/common/types.ts";
  import { fieldId, inputValue as value } from "#lib/components/inspector/fields.ts";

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
      onchange={(v) => set({ mode: v })}
    />
  </div>
  {#if merge.mode === "text"}
    <div class="field" style="flex: 0 0 110px">
      <Label for={inputId("merge-separator")}>Separator</Label>
      <Input
        id={inputId("merge-separator")}
        value={merge.separator.replaceAll("\n", "\\n")}
        oninput={(e) => set({ separator: value(e).replaceAll("\\n", "\n") })}
      />
    </div>
  {/if}
</div>
<p class="hint">
  Waits for every connected input. As a JSON object, each input appears under the name of the node it came from, so a
  Claude node can tell the parts apart; inputs that are JSON stay JSON. In the separator, <code>\n</code> means a new line.
</p>
