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
    const pages = accounts.list.find((connected) => connected.key === account)?.pages ?? [];
    const list = pages
      .filter((page) => !instagram || page.instagram)
      .map((page) => ({
        value: page.id,
        label: instagram && page.instagram ? `@${page.instagram.username} (${page.name})` : page.name,
      }));
    if (value && !list.some((option) => option.value === value)) {
      list.push({
        value,
        label: `${value} (not found)`,
      });
    }

    const nothingToChoose = instagram ? "No linked Instagram account" : "No Pages";

    return [{ value: NONE, label: list.length ? "Choose" : nothingToChoose }, ...list];
  });
</script>

<div class="field">
  <Label for={id}>{instagram ? "Instagram account" : "Page"}</Label>
  <Choice {id} value={value || NONE} {options} onchange={(value) => onchange(value === NONE ? "" : value)} />
</div>
