<script lang="ts">
  import TextField from "#lib/components/controls/TextField.svelte";
  import TextareaField from "#lib/components/controls/TextareaField.svelte";
  import Choice from "#lib/components/controls/Choice.svelte";
  import EncodingField from "#lib/components/inspector/fields/EncodingField.svelte";
  import { fieldId } from "#lib/components/inspector/fields/fields.ts";
  import PlaceholderHelp from "#lib/components/inspector/PlaceholderHelp.svelte";
  import { Label } from "#lib/components/ui/label/index.js";
  import type { AzureConfig } from "#lib/common/types";

  /** Settings fields of Azure nodes. */
  let {
    nodeId,
    config: azure,
    set,
  }: {
    nodeId: string;
    config: AzureConfig;
    set: (patch: Partial<AzureConfig>) => void;
  } = $props();

  const inputId = (field: string) => fieldId(nodeId, field);
  const storage = $derived(azure.action.startsWith("blob-"));
  const hasContent = $derived(
    azure.action === "blob-put" ||
      azure.action === "servicebus-send" ||
      (azure.action === "function-call" && azure.method === "POST"),
  );

  /** What the content field holds, for the actions where it isn't a file's content. */
  const CONTENT_LABELS: Partial<Record<typeof azure.action, string>> = {
    "servicebus-send": "Message",
    "function-call": "Request body",
  };
  const contentLabel = $derived(CONTENT_LABELS[azure.action] ?? "Content");
</script>

<div class="field">
  <Label for={inputId("azure-action")}>Action</Label>
  <Choice
    id={inputId("azure-action")}
    value={azure.action}
    options={[
      { value: "blob-get", label: "Blob Storage: read a file" },
      { value: "blob-put", label: "Blob Storage: write a file (replace it)" },
      { value: "blob-list", label: "Blob Storage: list a folder" },
      { value: "function-call", label: "Call an Azure Function" },
      { value: "servicebus-send", label: "Service Bus: send a message" },
    ]}
    onchange={(value) => set({ action: value })}
  />
</div>
{#if storage}
  <TextField
    id={inputId("azure-container")}
    label="Container"
    class="mono"
    value={azure.container}
    onchange={(value) => set({ container: value })}
  />
  <TextField
    id={inputId("azure-blob")}
    label={azure.action === "blob-list" ? "Folder (empty for the top)" : "Blob (file path)"}
    class="mono"
    placeholder={azure.action === "blob-list" ? "reports" : "reports/today.csv"}
    value={azure.blob}
    onchange={(value) => set({ blob: value })}
  />
  <TextField
    id={inputId("azure-storage-secret")}
    label="Connection string secret"
    class="mono"
    value={azure.storageSecret}
    onchange={(value) => set({ storageSecret: value })}
  />
{:else if azure.action === "function-call"}
  <div class="row">
    <div class="field" style="flex: 0 0 96px">
      <Label for={inputId("azure-method")}>Method</Label>
      <Choice
        id={inputId("azure-method")}
        value={azure.method}
        options={[
          { value: "POST", label: "POST" },
          { value: "GET", label: "GET" },
        ]}
        onchange={(value) => set({ method: value })}
      />
    </div>
    <TextField
      id={inputId("azure-url")}
      label="URL"
      class="mono"
      placeholder="https://my-app.azurewebsites.net/api/report"
      value={azure.url}
      onchange={(value) => set({ url: value })}
    />
  </div>
  <TextField
    id={inputId("azure-function-key")}
    label="Function key secret (optional)"
    class="mono"
    placeholder="Empty for an anonymous function"
    value={azure.functionKeySecret}
    onchange={(value) => set({ functionKeySecret: value })}
  />
{:else}
  <TextField
    id={inputId("azure-queue")}
    label="Queue or topic"
    class="mono"
    value={azure.queue}
    onchange={(value) => set({ queue: value })}
  />
  <TextField
    id={inputId("azure-sb-secret")}
    label="Connection string secret"
    class="mono"
    value={azure.serviceBusSecret}
    onchange={(value) => set({ serviceBusSecret: value })}
  />
{/if}
{#if azure.action === "blob-get" || azure.action === "blob-put"}
  <EncodingField id={inputId("azure-encoding")} value={azure.encoding} onchange={(encoding) => set({ encoding })} />
{/if}
{#if hasContent}
  <TextareaField
    id={inputId("azure-content")}
    label={contentLabel}
    class="mono"
    rows={5}
    value={azure.content}
    onchange={(value) => set({ content: value })}
  />
{/if}
<PlaceholderHelp />
<p class="hint">
  Connection strings and keys are read from <code>.env</code> as secrets, such as
  <code>SECRET_AZURE_STORAGE_CONNECTION_STRING</code>. A storage connection string can hold an account key or a SAS
  token; prefer a SAS token limited to one container. Files can be up to 5 MB. Writing and sending pass the input on;
  listing outputs a JSON list of names, sizes and dates.
</p>
