<script lang="ts">
  import type { PageProps } from "./$types";

  let { data, form }: PageProps = $props();
</script>

<svelte:head><title>Sign in · AI Workflow Automation</title></svelte:head>

<main class="login">
  <form method="POST">
    <div class="brand"><span class="brand-mark">✦</span> Workflows</div>
    <label>
      Password
      <!-- svelte-ignore a11y_autofocus -->
      <input type="password" name="password" autocomplete="current-password" required autofocus />
    </label>
    <input type="hidden" name="next" value={data.next} />
    {#if form?.wrong}<p class="error-text">That password isn't right.</p>{/if}
    <button class="primary" type="submit">Sign in</button>
  </form>
</main>
