<script lang="ts">
  import Choice from "#lib/components/controls/Choice.svelte";
  import PlaceholderHelp from "#lib/components/inspector/PlaceholderHelp.svelte";
  import { Input } from "#lib/components/ui/input/index.js";
  import { Label } from "#lib/components/ui/label/index.js";
  import type { BrowserConfig } from "#lib/common/types.ts";
  import { fieldId, inputValue as value } from "#lib/components/inspector/fields.ts";

  /** Settings fields of Browser nodes. */
  let {
    nodeId,
    config: browser,
    set,
  }: { nodeId: string; config: BrowserConfig; set: (patch: Partial<BrowserConfig>) => void } = $props();

  const fid = (field: string) => fieldId(nodeId, field);
</script>

<div class="field">
  <Label for={fid("page-url")}>Page URL</Label>
  <Input id={fid("page-url")} value={browser.url} oninput={(e) => set({ url: value(e) })} />
</div>
<div class="field">
  <Label for={fid("browser-action")}>Read</Label>
  <Choice
    id={fid("browser-action")}
    value={browser.action}
    options={[
      { value: "text", label: "The page's text" },
      { value: "html", label: "The page's HTML" },
      { value: "selector", label: "Text of matching elements" },
      { value: "links", label: "The page's links" },
    ]}
    onchange={(v) => set({ action: v })}
  />
</div>
{#if browser.action === "selector"}
  <div class="field">
    <Label for={fid("selector")}>CSS selector</Label>
    <Input
      id={fid("selector")}
      class="mono"
      value={browser.selector}
      oninput={(e) => set({ selector: value(e) })}
      placeholder="article h2"
    />
  </div>
{/if}
<div class="field">
  <Label for={fid("wait-for")}>Wait for (optional)</Label>
  <Input
    id={fid("wait-for")}
    class="mono"
    value={browser.waitFor}
    oninput={(e) => set({ waitFor: value(e) })}
    placeholder=".results"
  />
</div>
<p class="hint">
  Opens the page in headless Chromium, so pages that build their content with JavaScript work too. "Wait for" waits
  until an element matching the selector appears. Matching elements and links come out as JSON lists.
</p>
<PlaceholderHelp />
