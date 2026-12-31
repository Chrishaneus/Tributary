<script lang="ts">
  import { fieldId, inputValue as value } from "#lib/components/inspector/fields.ts";
  import PlaceholderHelp from "#lib/components/inspector/PlaceholderHelp.svelte";
  import { Input } from "#lib/components/ui/input/index.js";
  import { Label } from "#lib/components/ui/label/index.js";
  import type { RssConfig } from "#lib/common/types.ts";
  import { MAX_FEED_ITEMS } from "#lib/common/validation/limits.ts";

  /** Settings fields of RSS feed nodes. */
  let {
    nodeId,
    config: rss,
    set,
  }: {
    nodeId: string;
    config: RssConfig;
    set: (patch: Partial<RssConfig>) => void;
  } = $props();

  const inputId = (field: string) => fieldId(nodeId, field);
</script>

<div class="field">
  <Label for={inputId("feed-url")}>Feed URL</Label>
  <Input
    id={inputId("feed-url")}
    value={rss.url}
    oninput={(e) => set({ url: value(e) })}
    placeholder="https://example.com/feed.xml"
  />
</div>
<div class="field">
  <Label for={inputId("limit")}>Newest items to keep</Label>
  <Input
    id={inputId("limit")}
    type="number"
    min="1"
    max={MAX_FEED_ITEMS}
    value={rss.limit}
    oninput={(e) => set({ limit: Number(value(e)) })}
  />
</div>
<p class="hint">
  Reads RSS and Atom feeds. The output is a JSON list of items with <code>title</code>, <code>link</code>,
  <code>published</code> and <code>summary</code>, ready for a Filter node or "Run once per item".
</p>
<PlaceholderHelp />
