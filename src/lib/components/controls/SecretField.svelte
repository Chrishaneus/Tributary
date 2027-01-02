<script lang="ts">
  import { SECRET_NAME, SECRET_PREFIX } from "#lib/common/constants";
  import SecretValue from "#lib/components/controls/SecretValue.svelte";
  import TextField from "#lib/components/controls/TextField.svelte";
  import type { ComponentProps } from "svelte";

  let { value = $bindable(), ...rest }: Omit<ComponentProps<typeof TextField>, "children" | "type"> = $props();

  const name = $derived((value ?? "").trim());
</script>

<!-- The name of the secret a setting uses, with whether it's set and a field for its value. Only the name is saved with
the workflow or setting. -->
<TextField {...rest} class="mono" bind:value>
  {#if SECRET_NAME.test(name)}
    {#key name}
      <SecretValue variable={SECRET_PREFIX + name} />
    {/key}
  {/if}
</TextField>
