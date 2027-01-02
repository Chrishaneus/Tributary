<script lang="ts">
  import { api } from "#lib/client/api/endpoints.ts";
  import { shortTime } from "#lib/client/format.ts";
  import type { PendingApproval } from "#lib/common/types";
  import { Button } from "#lib/components/ui/button/index.js";
  import { Input } from "#lib/components/ui/input/index.js";

  /** Changes when a run in this page starts waiting, so the list reloads at once. */
  let { refreshKey }: { refreshKey: number } = $props();

  /** How often to look for approvals from other runs (webhooks, schedules, other tabs). */
  const POLL_MS = 5000;

  let approvals = $state<PendingApproval[]>([]);
  let notes = $state<Record<string, string>>({});
  let error = $state("");
  let busy = $state<string | null>(null);

  async function load() {
    try {
      approvals = await api.listApprovals();
      error = "";
    } catch (failure) {
      error = (failure as Error).message;
    }
  }

  $effect(() => {
    void refreshKey;
    load();
    const timer = setInterval(load, POLL_MS);

    return () => clearInterval(timer);
  });

  async function answer(
    approval: PendingApproval,
    approved: boolean,
  ) {
    busy = approval.id;
    try {
      await api.decideApproval(approval.id, approved, notes[approval.id] ?? "");
    } catch (failure) {
      error = (failure as Error).message;
    } finally {
      busy = null;
      await load();
    }
  }
</script>

{#if approvals.length > 0 || error}
  <div class="section-title">Approvals ({approvals.length})</div>
  {#if error}<p class="hint error-text">{error}</p>{/if}
  <ul class="approvals">
    {#each approvals as approval (approval.id)}
      <li>
        <div class="hint">
          <strong>{approval.workflowName}</strong> · {approval.nodeLabel} · until {shortTime(approval.expiresAt)}
        </div>
        <pre>{approval.message}</pre>
        <Input
          aria-label="Note (optional)"
          placeholder="Note (optional)"
          value={notes[approval.id] ?? ""}
          oninput={(event) => (notes[approval.id] = (event.currentTarget as HTMLInputElement).value)}
        />
        <div class="flex gap-2">
          <Button size="sm" disabled={busy === approval.id} onclick={() => answer(approval, true)}>Approve</Button>
          <Button size="sm" variant="outline" disabled={busy === approval.id} onclick={() => answer(approval, false)}>
            Reject
          </Button>
        </div>
      </li>
    {/each}
  </ul>
{/if}
