<script lang="ts">
  import TextField from "#lib/components/controls/TextField.svelte";
  import NumberField from "#lib/components/controls/NumberField.svelte";
  import { fieldId } from "#lib/components/inspector/fields.ts";
  import PlaceholderHelp from "#lib/components/inspector/PlaceholderHelp.svelte";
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

<TextField
  id={inputId("feed-url")}
  label="Feed URL"
  placeholder="https://example.com/feed.xml"
  value={rss.url}
  onchange={(v) => set({ url: v })}
/>
<NumberField
  id={inputId("limit")}
  label="Newest items to keep"
  min="1"
  max={MAX_FEED_ITEMS}
  value={rss.limit}
  onchange={(v) => set({ limit: v })}
/>
<p class="hint">
  Reads RSS and Atom feeds. The output is a JSON list of items with <code>title</code>, <code>link</code>,
  <code>published</code> and <code>summary</code>, ready for a Filter node or "Run once per item".
</p>
<PlaceholderHelp />
