<script lang="ts">
  import { fieldId, inputValue as value } from "#lib/components/inspector/fields.ts";
  import PlaceholderHelp from "#lib/components/inspector/PlaceholderHelp.svelte";
  import { Input } from "#lib/components/ui/input/index.js";
  import { Label } from "#lib/components/ui/label/index.js";
  import { Textarea } from "#lib/components/ui/textarea/index.js";
  import type { ApprovalConfig } from "#lib/common/types.ts";
  import { MAX_APPROVAL_MINUTES } from "#lib/common/validation/limits.ts";

  /** Settings fields of Approval nodes. */
  let {
    nodeId,
    config: approval,
    set,
  }: {
    nodeId: string;
    config: ApprovalConfig;
    set: (patch: Partial<ApprovalConfig>) => void;
  } = $props();

  const inputId = (field: string) => fieldId(nodeId, field);
</script>

<div class="field">
  <Label for={inputId("ask")}>What to ask</Label>
  <Textarea
    id={inputId("ask")}
    class="mono"
    rows={5}
    value={approval.message}
    oninput={(e) => set({ message: value(e) })}
  />
</div>
<PlaceholderHelp />
<div class="field">
  <Label for={inputId("approval-timeout")}>Wait at most (minutes)</Label>
  <Input
    id={inputId("approval-timeout")}
    type="number"
    min="1"
    max={MAX_APPROVAL_MINUTES}
    value={approval.timeoutMinutes}
    oninput={(e) => set({ timeoutMinutes: Number(value(e)) })}
  />
</div>
<p class="hint">
  The run pauses here and the question appears under <strong>Approvals</strong> in the side panel, also for runs started
  by a webhook or a schedule. Approving continues down the <code>approved</code> branch, rejecting down
  <code>rejected</code>; the input passes through unchanged. If no one answers in time, the run stops with an error.
  Waiting approvals don't survive a server restart.
</p>
