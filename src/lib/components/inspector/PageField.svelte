<script lang="ts">
  import { accounts } from "#lib/client/state/accounts.svelte.ts";
  import Choice from "#lib/components/controls/Choice.svelte";
  import { Label } from "#lib/components/ui/label/index.js";

  /** Picks one of the Pages a connected Meta account manages; for Instagram, only Pages with an account. */
  let {
    id,
    account,
    value,
    instagram = false,
    onchange,
  }: {
    id: string;
    account: string;
    value: string;
    instagram?: boolean;
    onchange: (page: string) => void;
  } = $props();

  const NONE = "__none";
  const options = $derived.by(() => {
    const pages = accounts.list.find((a) => a.key === account)?.pages ?? [];
    const list = pages
      .filter((p) => !instagram || p.instagram)
      .map((p) => ({ value: p.id, label: instagram && p.instagram ? `@${p.instagram.username} (${p.name})` : p.name }));
    if (value && !list.some((o) => o.value === value)) list.push({ value, label: `${value} (not found)` });

    const nothingToChoose = instagram ? "No linked Instagram account" : "No Pages";
    return [{ value: NONE, label: list.length ? "Choose" : nothingToChoose }, ...list];
  });
</script>

<div class="field">
  <Label for={id}>{instagram ? "Instagram account" : "Page"}</Label>
  <Choice {id} value={value || NONE} {options} onchange={(v) => onchange(v === NONE ? "" : v)} />
</div>
