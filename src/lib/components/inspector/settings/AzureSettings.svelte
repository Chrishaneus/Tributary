<script lang="ts">
  import Choice from "#lib/components/controls/Choice.svelte";
  import { fieldId, inputValue as value } from "#lib/components/inspector/fields.ts";
  import PlaceholderHelp from "#lib/components/inspector/PlaceholderHelp.svelte";
  import { Input } from "#lib/components/ui/input/index.js";
  import { Label } from "#lib/components/ui/label/index.js";
  import { Textarea } from "#lib/components/ui/textarea/index.js";
  import type { AzureConfig } from "#lib/common/types.ts";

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
    onchange={(v) => set({ action: v })}
  />
</div>
{#if storage}
  <div class="field">
    <Label for={inputId("azure-container")}>Container</Label>
    <Input
      id={inputId("azure-container")}
      class="mono"
      value={azure.container}
      oninput={(e) => set({ container: value(e) })}
    />
  </div>
  <div class="field">
    <Label for={inputId("azure-blob")}>
      {azure.action === "blob-list" ? "Folder (empty for the top)" : "Blob (file path)"}
    </Label>
    <Input
      id={inputId("azure-blob")}
      class="mono"
      value={azure.blob}
      oninput={(e) => set({ blob: value(e) })}
      placeholder={azure.action === "blob-list" ? "reports" : "reports/today.csv"}
    />
  </div>
  <div class="field">
    <Label for={inputId("azure-storage-secret")}>Connection string secret</Label>
    <Input
      id={inputId("azure-storage-secret")}
      class="mono"
      value={azure.storageSecret}
      oninput={(e) => set({ storageSecret: value(e) })}
    />
  </div>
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
        onchange={(v) => set({ method: v })}
      />
    </div>
    <div class="field">
      <Label for={inputId("azure-url")}>URL</Label>
      <Input
        id={inputId("azure-url")}
        class="mono"
        value={azure.url}
        oninput={(e) => set({ url: value(e) })}
        placeholder="https://my-app.azurewebsites.net/api/report"
      />
    </div>
  </div>
  <div class="field">
    <Label for={inputId("azure-function-key")}>Function key secret (optional)</Label>
    <Input
      id={inputId("azure-function-key")}
      class="mono"
      value={azure.functionKeySecret}
      oninput={(e) => set({ functionKeySecret: value(e) })}
      placeholder="Empty for an anonymous function"
    />
  </div>
{:else}
  <div class="field">
    <Label for={inputId("azure-queue")}>Queue or topic</Label>
    <Input id={inputId("azure-queue")} class="mono" value={azure.queue} oninput={(e) => set({ queue: value(e) })} />
  </div>
  <div class="field">
    <Label for={inputId("azure-sb-secret")}>Connection string secret</Label>
    <Input
      id={inputId("azure-sb-secret")}
      class="mono"
      value={azure.serviceBusSecret}
      oninput={(e) => set({ serviceBusSecret: value(e) })}
    />
  </div>
{/if}
{#if hasContent}
  <div class="field">
    <Label for={inputId("azure-content")}>{contentLabel}</Label>
    <Textarea
      id={inputId("azure-content")}
      class="mono"
      rows={5}
      value={azure.content}
      oninput={(e) => set({ content: value(e) })}
    />
  </div>
{/if}
<PlaceholderHelp />
<p class="hint">
  Connection strings and keys are read from <code>.env</code> as secrets, such as
  <code>SECRET_AZURE_STORAGE_CONNECTION_STRING</code>. A storage connection string can hold an account key or a SAS
  token; prefer a SAS token limited to one container. Files are text or JSON, up to 5 MB. Writing and sending pass the
  input on; listing outputs a JSON list of names, sizes and dates.
</p>
