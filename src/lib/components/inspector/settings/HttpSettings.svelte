<script lang="ts">
  import type { HttpConfig } from "#lib/common/types";
  import Choice from "#lib/components/controls/Choice.svelte";
  import TextareaField from "#lib/components/controls/TextareaField.svelte";
  import TextField from "#lib/components/controls/TextField.svelte";
  import CheckField from "#lib/components/inspector/fields/CheckField.svelte";
  import { fieldId } from "#lib/components/inspector/fields/fields.ts";
  import PlaceholderHelp from "#lib/components/inspector/PlaceholderHelp.svelte";
  import { Label } from "#lib/components/ui/label/index.js";

  /** Settings fields of HTTP request nodes. */
  let {
    nodeId,
    config: http,
    set,
  }: {
    nodeId: string;
    config: HttpConfig;
    set: (patch: Partial<HttpConfig>) => void;
  } = $props();

  const inputId = (field: string) => fieldId(nodeId, field);
</script>

<div class="row">
  <div class="field" style="flex: 0 0 104px">
    <Label for={inputId("method")}>Method</Label>
    <Choice
      id={inputId("method")}
      value={http.method}
      options={(["GET", "POST", "PUT", "DELETE"] as const).map((method) => ({ value: method, label: method }))}
      onchange={(value) => set({ method: value })}
    />
  </div>
  <TextField id={inputId("url")} label="URL" value={http.url} onchange={(value) => set({ url: value })} />
</div>
<TextareaField
  id={inputId("headers")}
  label="Headers (JSON)"
  class="mono"
  rows={3}
  value={http.headers}
  onchange={(value) => set({ headers: value })}
/>
{#if http.method !== "GET"}
  <TextareaField
    id={inputId("body")}
    label="Body"
    class="mono"
    rows={5}
    value={http.body}
    onchange={(value) => set({ body: value })}
  />
{/if}
<CheckField
  id={inputId("extract")}
  label="Convert HTML pages to readable text"
  checked={http.extractText ?? false}
  onchange={(value) => set({ extractText: value })}
/>
<PlaceholderHelp />
<p class="hint">
  For API keys and tokens, write <code>{"{{secret.NAME}}"}</code> and add <code>NAME</code> under
  <strong>Settings › Secrets</strong>. The value never appears in the workflow, the browser, or run history.
</p>
