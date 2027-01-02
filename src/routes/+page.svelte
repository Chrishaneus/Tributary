<script lang="ts">
  import Editor from "#lib/components/editor/Editor.svelte";
  import type { PageProps } from "./$types";
  import { SvelteFlowProvider } from "@xyflow/svelte";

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
