<script lang="ts">
  import TextareaField from "#lib/components/controls/TextareaField.svelte";
  import NumberField from "#lib/components/controls/NumberField.svelte";
  import { fieldId } from "#lib/components/inspector/fields.ts";
  import PlaceholderHelp from "#lib/components/inspector/PlaceholderHelp.svelte";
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

<TextareaField
  id={inputId("ask")}
  label="What to ask"
  class="mono"
  rows={5}
  value={approval.message}
  onchange={(value) => set({ message: value })}
/>
<PlaceholderHelp />
<NumberField
  id={inputId("approval-timeout")}
  label="Wait at most (minutes)"
  min="1"
  max={MAX_APPROVAL_MINUTES}
  value={approval.timeoutMinutes}
  onchange={(value) => set({ timeoutMinutes: value })}
/>
<p class="hint">
  The run pauses here and the question appears under <strong>Approvals</strong> in the side panel, also for runs started
  by a webhook or a schedule. Approving continues down the <code>approved</code> branch, rejecting down
  <code>rejected</code>; the input passes through unchanged. If no one answers in time, the run stops with an error.
  Waiting approvals don't survive a server restart.
</p>
