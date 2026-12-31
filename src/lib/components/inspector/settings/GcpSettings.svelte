<script lang="ts">
  import Choice from "#lib/components/controls/Choice.svelte";
  import { fieldId, inputValue as value } from "#lib/components/inspector/fields.ts";
  import PlaceholderHelp from "#lib/components/inspector/PlaceholderHelp.svelte";
  import { Input } from "#lib/components/ui/input/index.js";
  import { Label } from "#lib/components/ui/label/index.js";
  import { Textarea } from "#lib/components/ui/textarea/index.js";
  import type { GcpConfig } from "#lib/common/types.ts";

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
    onchange={(v) => set({ action: v })}
  />
</div>
{#if storage}
  <div class="field">
    <Label for={inputId("gcp-bucket")}>Bucket</Label>
    <Input id={inputId("gcp-bucket")} class="mono" value={gcp.bucket} oninput={(e) => set({ bucket: value(e) })} />
  </div>
  <div class="field">
    <Label for={inputId("gcp-object")}>
      {gcp.action === "gcs-list" ? "Folder (empty for the top)" : "Object (file path)"}
    </Label>
    <Input
      id={inputId("gcp-object")}
      class="mono"
      value={gcp.object}
      oninput={(e) => set({ object: value(e) })}
      placeholder={gcp.action === "gcs-list" ? "reports" : "reports/today.csv"}
    />
  </div>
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
        onchange={(v) => set({ method: v })}
      />
    </div>
    <div class="field">
      <Label for={inputId("gcp-url")}>URL</Label>
      <Input
        id={inputId("gcp-url")}
        class="mono"
        value={gcp.url}
        oninput={(e) => set({ url: value(e) })}
        placeholder="https://report-abc123-uc.a.run.app/"
      />
    </div>
  </div>
{:else}
  <div class="field">
    <Label for={inputId("gcp-topic")}>Topic</Label>
    <Input
      id={inputId("gcp-topic")}
      class="mono"
      value={gcp.topic}
      oninput={(e) => set({ topic: value(e) })}
      placeholder="orders, or projects/my-project/topics/orders"
    />
  </div>
{/if}
{#if hasContent}
  <div class="field">
    <Label for={inputId("gcp-content")}>{contentLabel}</Label>
    <Textarea
      id={inputId("gcp-content")}
      class="mono"
      rows={5}
      value={gcp.content}
      oninput={(e) => set({ content: value(e) })}
    />
  </div>
{/if}
<PlaceholderHelp />

<div class="field">
  <Label for={inputId("gcp-key")}>Service account key secret</Label>
  <Input id={inputId("gcp-key")} class="mono" value={gcp.keySecret} oninput={(e) => set({ keySecret: value(e) })} />
</div>
<div class="field">
  <Label for={inputId("gcp-endpoint")}>Endpoint (optional)</Label>
  <Input
    id={inputId("gcp-endpoint")}
    class="mono"
    value={gcp.endpoint}
    oninput={(e) => set({ endpoint: value(e) })}
    placeholder="Empty for Google; or an emulator"
  />
</div>
<p class="hint">
  The service account's JSON key is read from <code>SECRET_GCP_SERVICE_ACCOUNT</code> (or the name above) in
  <code>.env</code>, as the file's text or in base64. Give the account only the roles the workflow needs, such as
  Storage Object Viewer on one bucket. Files are text or JSON, up to 5 MB. Writing and publishing pass the input on;
  listing outputs a JSON list of names, sizes and dates. Cloud Run services and functions are called with the account's
  ID token, so ones that require sign-in work.
</p>
