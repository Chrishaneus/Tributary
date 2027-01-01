<script lang="ts">
  import TextField from "#lib/components/controls/TextField.svelte";
  import TextareaField from "#lib/components/controls/TextareaField.svelte";
  import Choice from "#lib/components/controls/Choice.svelte";
  import EncodingField from "#lib/components/inspector/fields/EncodingField.svelte";
  import { fieldId } from "#lib/components/inspector/fields/fields.ts";
  import PlaceholderHelp from "#lib/components/inspector/PlaceholderHelp.svelte";
  import { Label } from "#lib/components/ui/label/index.js";
  import type { GcpConfig } from "#lib/common/types";

  /** Settings fields of Google Cloud nodes. */
  let {
    nodeId,
    config: gcp,
    set,
  }: {
    nodeId: string;
    config: GcpConfig;
    set: (patch: Partial<GcpConfig>) => void;
  } = $props();

  const inputId = (field: string) => fieldId(nodeId, field);
  const storage = $derived(gcp.action.startsWith("gcs-"));
  const hasContent = $derived(
    gcp.action === "gcs-put" || gcp.action === "pubsub-publish" || (gcp.action === "run-call" && gcp.method === "POST"),
  );

  /** What the content field holds, for the actions where it isn't a file's content. */
  const CONTENT_LABELS: Partial<Record<typeof gcp.action, string>> = {
    "pubsub-publish": "Message",
    "run-call": "Request body",
  };
  const contentLabel = $derived(CONTENT_LABELS[gcp.action] ?? "Content");
</script>

<div class="field">
  <Label for={inputId("gcp-action")}>Action</Label>
  <Choice
    id={inputId("gcp-action")}
    value={gcp.action}
    options={[
      { value: "gcs-get", label: "Cloud Storage: read a file" },
      { value: "gcs-put", label: "Cloud Storage: write a file (replace it)" },
      { value: "gcs-list", label: "Cloud Storage: list a folder" },
      { value: "run-call", label: "Call a Cloud Run service or function" },
      { value: "pubsub-publish", label: "Pub/Sub: publish a message" },
    ]}
    onchange={(value) => set({ action: value })}
  />
</div>
{#if storage}
  <TextField
    id={inputId("gcp-bucket")}
    label="Bucket"
    class="mono"
    value={gcp.bucket}
    onchange={(value) => set({ bucket: value })}
  />
  <TextField
    id={inputId("gcp-object")}
    label={gcp.action === "gcs-list" ? "Folder (empty for the top)" : "Object (file path)"}
    class="mono"
    placeholder={gcp.action === "gcs-list" ? "reports" : "reports/today.csv"}
    value={gcp.object}
    onchange={(value) => set({ object: value })}
  />
{:else if gcp.action === "run-call"}
  <div class="row">
    <div class="field" style="flex: 0 0 96px">
      <Label for={inputId("gcp-method")}>Method</Label>
      <Choice
        id={inputId("gcp-method")}
        value={gcp.method}
        options={[
          { value: "POST", label: "POST" },
          { value: "GET", label: "GET" },
        ]}
        onchange={(value) => set({ method: value })}
      />
    </div>
    <TextField
      id={inputId("gcp-url")}
      label="URL"
      class="mono"
      placeholder="https://report-abc123-uc.a.run.app/"
      value={gcp.url}
      onchange={(value) => set({ url: value })}
    />
  </div>
{:else}
  <TextField
    id={inputId("gcp-topic")}
    label="Topic"
    class="mono"
    placeholder="orders, or projects/my-project/topics/orders"
    value={gcp.topic}
    onchange={(value) => set({ topic: value })}
  />
{/if}
{#if gcp.action === "gcs-get" || gcp.action === "gcs-put"}
  <EncodingField id={inputId("gcp-encoding")} value={gcp.encoding} onchange={(encoding) => set({ encoding })} />
{/if}
{#if hasContent}
  <TextareaField
    id={inputId("gcp-content")}
    label={contentLabel}
    class="mono"
    rows={5}
    value={gcp.content}
    onchange={(value) => set({ content: value })}
  />
{/if}
<PlaceholderHelp />

<TextField
  id={inputId("gcp-key")}
  label="Service account key secret"
  class="mono"
  value={gcp.keySecret}
  onchange={(value) => set({ keySecret: value })}
/>
<TextField
  id={inputId("gcp-endpoint")}
  label="Endpoint (optional)"
  class="mono"
  placeholder="Empty for Google; or an emulator"
  value={gcp.endpoint}
  onchange={(value) => set({ endpoint: value })}
/>
<p class="hint">
  The service account's JSON key is read from <code>SECRET_GCP_SERVICE_ACCOUNT</code> (or the name above) in
  <code>.env</code>, as the file's text or in base64. Give the account only the roles the workflow needs, such as
  Storage Object Viewer on one bucket. Files can be up to 5 MB. Writing and publishing pass the input on; listing
  outputs a JSON list of names, sizes and dates. Cloud Run services and functions are called with the account's ID
  token, so ones that require sign-in work.
</p>
