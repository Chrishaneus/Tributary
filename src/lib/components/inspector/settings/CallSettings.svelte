<script lang="ts">
  import { api } from "#lib/client/api.ts";
  import Choice from "#lib/components/controls/Choice.svelte";
  import { fieldId, inputValue as value } from "#lib/components/inspector/fields.ts";
  import PlaceholderHelp from "#lib/components/inspector/PlaceholderHelp.svelte";
  import { Label } from "#lib/components/ui/label/index.js";
  import { Textarea } from "#lib/components/ui/textarea/index.js";
  import type { CallConfig } from "#lib/common/types.ts";

  /** Settings fields of Call workflow nodes. */
  let {
    nodeId,
    config: call,
    set,
  }: { nodeId: string; config: CallConfig; set: (patch: Partial<CallConfig>) => void } = $props();

  const fid = (field: string) => fieldId(nodeId, field);

  let saved = $state<{ id: string; name: string }[]>([]);
  let loadError = $state("");
  api.listWorkflows().then(
    (list) => (saved = list.map((w) => ({ id: w.id, name: w.name }))),
    (err: Error) => (loadError = err.message),
  );

  const options = $derived([
    { value: "", label: "Choose a workflow…" },
    ...saved.map((w) => ({ value: w.id, label: w.name })),
    // A workflow that was deleted, or isn't listed yet, stays selectable so the setting isn't lost.
    ...(call.workflowId && !saved.some((w) => w.id === call.workflowId)
      ? [{ value: call.workflowId, label: `${call.workflowId} (not found)` }]
      : []),
  ]);
</script>

<div class="field">
  <Label for={fid("workflow")}>Workflow</Label>
  <Choice id={fid("workflow")} value={call.workflowId} {options} onchange={(v) => set({ workflowId: v })} />
</div>
{#if loadError}
  <p class="hint">Couldn't list the saved workflows: {loadError}</p>
{/if}
<div class="field">
  <Label for={fid("input")}>Input</Label>
  <Textarea id={fid("input")} class="mono" rows={3} value={call.input} oninput={(e) => set({ input: value(e) })} />
  <PlaceholderHelp />
</div>
<p class="hint">
  Runs the saved version of that workflow with this input. Its Output results become this node's output: the text itself
  when there is one Output, otherwise a JSON object keyed by result label. If it fails, this node fails.
</p>
