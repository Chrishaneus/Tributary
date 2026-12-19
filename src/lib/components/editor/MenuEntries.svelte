<script lang="ts">
  import * as DropdownMenu from "#lib/components/ui/dropdown-menu/index.js";
  import type { MenuEntry } from "#lib/client/editor/menu/types.ts";
  import MenuEntries from "#lib/components/editor/MenuEntries.svelte";

  interface Props {
    entries: MenuEntry[];
    /** Runs an entry's action; the menu shows failures. */
    onrun: (run: () => void | Promise<void>) => void;
  }

  let { entries, onrun }: Props = $props();
</script>

{#each entries as entry, i (i)}
  {#if entry.type === "separator"}
    <DropdownMenu.Separator />
  {:else if entry.type === "heading"}
    <DropdownMenu.Label class="menu-heading">{entry.label}</DropdownMenu.Label>
  {:else if entry.type === "action"}
    <DropdownMenu.Item
      variant={entry.danger ? "destructive" : "default"}
      disabled={!!entry.disabled}
      title={entry.disabled || undefined}
      onSelect={() => onrun(entry.run)}
    >
      {entry.label}
      {#if entry.shortcut}<DropdownMenu.Shortcut>{entry.shortcut}</DropdownMenu.Shortcut>{/if}
    </DropdownMenu.Item>
  {:else if entry.type === "checkbox"}
    <DropdownMenu.CheckboxItem
      checked={entry.checked}
      disabled={!!entry.disabled}
      title={entry.disabled || undefined}
      closeOnSelect
      onCheckedChange={(checked) => onrun(() => entry.toggle(checked))}
    >
      {entry.label}
    </DropdownMenu.CheckboxItem>
  {:else if entry.type === "radio"}
    <DropdownMenu.Label class="menu-heading">{entry.label}</DropdownMenu.Label>
    <DropdownMenu.RadioGroup value={entry.value} onValueChange={(value) => onrun(() => entry.set(value))}>
      {#each entry.options as option (option.value)}
        <DropdownMenu.RadioItem value={option.value} disabled={!!entry.disabled} closeOnSelect>
          {option.label}
        </DropdownMenu.RadioItem>
      {/each}
    </DropdownMenu.RadioGroup>
  {:else if entry.type === "submenu"}
    <DropdownMenu.Sub>
      <DropdownMenu.SubTrigger disabled={!!entry.disabled} title={entry.disabled || undefined}>
        {entry.label}
      </DropdownMenu.SubTrigger>
      <DropdownMenu.SubContent class="menu-scroll">
        <MenuEntries entries={entry.entries} {onrun} />
      </DropdownMenu.SubContent>
    </DropdownMenu.Sub>
  {/if}
{/each}
