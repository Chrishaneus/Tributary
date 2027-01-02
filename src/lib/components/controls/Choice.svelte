<script lang="ts" generics="T extends string">
  import * as Select from "#lib/components/ui/select/index.js";

  interface Props {
    value: T;
    options: {
      value: T;
      label: string;
    }[];
    onchange: (value: T) => void;
    disabled?: boolean;
    id?: string;
    class?: string;
    "aria-label"?: string;
    /** Shown while nothing is picked. */
    placeholder?: string;
  }

  let {
    value,
    options,
    onchange,
    disabled = false,
    id,
    class: className,
    "aria-label": ariaLabel,
    placeholder = "",
  }: Props = $props();

  const selectedLabel = $derived(options.find((option) => option.value === value)?.label ?? (value || placeholder));
</script>

<!-- A single-choice select built on shadcn-svelte's Select. -->
<Select.Root type="single" {value} {disabled} onValueChange={(value) => onchange(value as T)}>
  <Select.Trigger {id} class={["w-full", className]} aria-label={ariaLabel}>{selectedLabel}</Select.Trigger>
  <Select.Content>
    {#each options as option (option.value)}
      <Select.Item value={option.value} label={option.label}>{option.label}</Select.Item>
    {/each}
  </Select.Content>
</Select.Root>
