<script lang="ts">
  import Choice from "#lib/components/controls/Choice.svelte";
  import { fieldId, inputValue as value } from "#lib/components/inspector/fields.ts";
  import { Input } from "#lib/components/ui/input/index.js";
  import { Label } from "#lib/components/ui/label/index.js";
  import type { LimitConfig } from "#lib/common/types.ts";

  /** Settings fields of Limit nodes. */
  let {
    nodeId,
    config: limit,
    set,
  }: {
    nodeId: string;
    config: LimitConfig;
    set: (patch: Partial<LimitConfig>) => void;
  } = $props();

  const inputId = (field: string) => fieldId(nodeId, field);
</script>

<div class="row">
  <div class="field">
    <Label for={inputId("take")}>Keep</Label>
    <Input
      id={inputId("take")}
      type="number"
      min="1"
      value={limit.take}
      oninput={(e) => set({ take: Number(value(e)) })}
    />
  </div>
  <div class="field">
    <Label for={inputId("from")}>Items from the</Label>
    <Choice
      id={inputId("from")}
      value={limit.from}
      options={[
        { value: "start", label: "start" },
        { value: "end", label: "end" },
      ]}
      onchange={(v) => set({ from: v })}
    />
  </div>
  <div class="field">
    <Label for={inputId("skip")}>After skipping</Label>
    <Input
      id={inputId("skip")}
      type="number"
      min="0"
      value={limit.skip}
      oninput={(e) => set({ skip: Number(value(e)) })}
    />
  </div>
</div>
<p class="hint">
  The input must be a JSON list. Put a Sort node first to keep, for example, the 5 newest or the 3 most voted items.
</p>
