<script lang="ts">
  import { SvelteFlowProvider } from "@xyflow/svelte";
  import Editor from "#lib/Editor.svelte";
  import type { PageProps } from "./$types";

  let { data }: PageProps = $props();
</script>

<SvelteFlowProvider>
  <Editor
    presets={data.presets}
    saved={data.saved}
    defaultModel={data.defaultModel}
    signInEnabled={data.signInEnabled}
  />
</SvelteFlowProvider>
