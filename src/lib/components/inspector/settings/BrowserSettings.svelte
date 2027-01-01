<script lang="ts">
  import TextField from "#lib/components/controls/TextField.svelte";
  import Choice from "#lib/components/controls/Choice.svelte";
  import PlaceholderHelp from "#lib/components/inspector/PlaceholderHelp.svelte";
  import { Label } from "#lib/components/ui/label/index.js";
  import type { BrowserConfig } from "#lib/common/types";
  import { fieldId } from "#lib/components/inspector/fields/fields.ts";

  /** Settings fields of Browser nodes. */
  let {
    nodeId,
    config: browser,
    set,
  }: {
    nodeId: string;
    config: BrowserConfig;
    set: (patch: Partial<BrowserConfig>) => void;
  } = $props();

  const inputId = (field: string) => fieldId(nodeId, field);
</script>

<TextField id={inputId("page-url")} label="Page URL" value={browser.url} onchange={(value) => set({ url: value })} />
<div class="field">
  <Label for={inputId("browser-action")}>Read</Label>
  <Choice
    id={inputId("browser-action")}
    value={browser.action}
    options={[
      { value: "text", label: "The page's text" },
      { value: "html", label: "The page's HTML" },
      { value: "selector", label: "Text of matching elements" },
      { value: "links", label: "The page's links" },
    ]}
    onchange={(value) => set({ action: value })}
  />
</div>
{#if browser.action === "selector"}
  <TextField
    id={inputId("selector")}
    label="CSS selector"
    class="mono"
    placeholder="article h2"
    value={browser.selector}
    onchange={(value) => set({ selector: value })}
  />
{/if}
<TextField
  id={inputId("wait-for")}
  label="Wait for (optional)"
  class="mono"
  placeholder=".results"
  value={browser.waitFor}
  onchange={(value) => set({ waitFor: value })}
/>
<p class="hint">
  Opens the page in headless Chromium, so pages that build their content with JavaScript work too. "Wait for" waits
  until an element matching the selector appears. Matching elements and links come out as JSON lists.
</p>
<PlaceholderHelp />
