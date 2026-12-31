<script lang="ts">
  import { accounts, loadAccounts } from "#lib/client/state/accounts.svelte.ts";
  import Choice from "#lib/components/controls/Choice.svelte";
  import { Label } from "#lib/components/ui/label/index.js";
  import type { AccountProvider } from "#lib/common/types.ts";

  /** Picks one of the connected accounts of a network. */
  let {
    id,
    provider,
    value,
    onchange,
  }: {
    id: string;
    provider: AccountProvider;
    value: string;
    onchange: (key: string) => void;
  } = $props();

  loadAccounts();

  const NONE = "__none";
  const options = $derived.by(() => {
    const list = accounts.list
      .filter((account) => account.provider === provider)
      .map((account) => ({ value: account.key, label: account.name }));
    // A chosen account that's been disconnected still shows, so it's clear what to fix.
    if (value && !list.some((option) => option.value === value)) {
      list.push({
        value,
        label: `${value} (not connected)`,
      });
    }

    return [{ value: NONE, label: list.length ? "Choose an account" : "No account connected" }, ...list];
  });
</script>

<div class="field">
  <Label for={id}>Account</Label>
  <Choice {id} value={value || NONE} {options} onchange={(value) => onchange(value === NONE ? "" : value)} />
</div>
{#if accounts.loaded && !accounts.list.some((account) => account.provider === provider)}
  <p class="hint">Connect an account under <strong>Settings › Connected accounts</strong> first.</p>
{/if}
