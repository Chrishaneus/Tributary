<script lang="ts">
  import CheckField from "#lib/components/inspector/CheckField.svelte";
  import Choice from "#lib/components/controls/Choice.svelte";
  import PlaceholderHelp from "#lib/components/inspector/PlaceholderHelp.svelte";
  import { Input } from "#lib/components/ui/input/index.js";
  import { Label } from "#lib/components/ui/label/index.js";
  import { Textarea } from "#lib/components/ui/textarea/index.js";
  import type { HttpConfig } from "#lib/common/types.ts";
  import { fieldId, inputValue as value } from "#lib/components/inspector/fields.ts";

  /** Settings fields of HTTP request nodes. */
  let {
    nodeId,
    config: http,
    set,
  }: { nodeId: string; config: HttpConfig; set: (patch: Partial<HttpConfig>) => void } = $props();

  const fid = (field: string) => fieldId(nodeId, field);
</script>

<div class="row">
  <div class="field" style="flex: 0 0 104px">
    <Label for={fid("method")}>Method</Label>
    <Choice
      id={fid("method")}
      value={http.method}
      options={(["GET", "POST", "PUT", "DELETE"] as const).map((m) => ({ value: m, label: m }))}
      onchange={(v) => set({ method: v })}
    />
  </div>
  <div class="field">
    <Label for={fid("url")}>URL</Label>
    <Input id={fid("url")} value={http.url} oninput={(e) => set({ url: value(e) })} />
  </div>
</div>
<div class="field">
  <Label for={fid("headers")}>Headers (JSON)</Label>
  <Textarea
    id={fid("headers")}
    class="mono"
    rows={3}
    value={http.headers}
    oninput={(e) => set({ headers: value(e) })}
  />
</div>
{#if http.method !== "GET"}
  <div class="field">
    <Label for={fid("body")}>Body</Label>
    <Textarea id={fid("body")} class="mono" rows={5} value={http.body} oninput={(e) => set({ body: value(e) })} />
  </div>
{/if}
<CheckField
  id={fid("extract")}
  label="Convert HTML pages to readable text"
  checked={http.extractText ?? false}
  onchange={(v) => set({ extractText: v })}
/>
<PlaceholderHelp />
<p class="hint">
  For API keys and tokens, write <code>{"{{secret.NAME}}"}</code> and set <code>SECRET_NAME</code> in
  <code>.env</code>. The value never appears in the workflow, the browser, or run history.
</p>
