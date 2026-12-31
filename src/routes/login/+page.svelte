<script lang="ts">
  import { Button } from "#lib/components/ui/button/index.js";
  import { Input } from "#lib/components/ui/input/index.js";
  import { Label } from "#lib/components/ui/label/index.js";
  import type { PageProps } from "./$types";

  let { data, form }: PageProps = $props();
</script>

<svelte:head><title>Sign in · Tributary</title></svelte:head>

<main class="login">
  <form method="POST">
    <div class="brand"><span class="brand-mark">✦</span> Tributary</div>
    <div class="field">
      <Label for="password">Password</Label>
      <Input id="password" type="password" name="password" autocomplete="current-password" required autofocus />
    </div>
    <input type="hidden" name="next" value={data.next} />
    {#if form && "wrong" in form}<p class="error-text">That password isn't right.</p>{/if}
    {#if form && "mustWait" in form}<p class="error-text">Too many wrong passwords. Try again in 15 minutes.</p>{/if}
    <Button type="submit" class="font-semibold">Sign in</Button>
  </form>
</main>
