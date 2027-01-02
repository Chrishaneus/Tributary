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
  let loadError = $state("");
  /** Why an answer didn't arrive. It stays until the next answer or Dismiss: the list reloads all the time. */
  let answerError = $state("");
  let busy = $state<string | null>(null);

  async function load() {
    try {
      approvals = await api.listApprovals();
      loadError = "";
    } catch (failure) {
      loadError = (failure as Error).message;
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
    answerError = "";
    try {
      await api.decideApproval(approval.id, approved, notes[approval.id] ?? "");
    } catch (failure) {
      answerError = `${approval.nodeLabel}: your answer didn't arrive. ${(failure as Error).message}`;
    } finally {
      busy = null;
      await load();
    }
  }
</script>

{#if approvals.length > 0 || loadError || answerError}
  <div class="section-title">Approvals ({approvals.length})</div>
  {#if loadError}<p class="hint error-text">{loadError}</p>{/if}
  {#if answerError}
    <div class="approval-error" role="alert">
      <p class="hint error-text">{answerError}</p>
      <Button size="xs" variant="ghost" onclick={() => (answerError = "")}>Dismiss</Button>
    </div>
  {/if}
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
