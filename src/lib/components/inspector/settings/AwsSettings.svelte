<script lang="ts">
  import TextField from "#lib/components/controls/TextField.svelte";
  import TextareaField from "#lib/components/controls/TextareaField.svelte";
  import Choice from "#lib/components/controls/Choice.svelte";
  import EncodingField from "#lib/components/inspector/fields/EncodingField.svelte";
  import { fieldId } from "#lib/components/inspector/fields/fields.ts";
  import PlaceholderHelp from "#lib/components/inspector/PlaceholderHelp.svelte";
  import { Label } from "#lib/components/ui/label/index.js";
  import type { AwsConfig } from "#lib/common/types";

  /** Settings fields of AWS nodes. */
  let {
    nodeId,
    config: aws,
    set,
  }: {
    nodeId: string;
    config: AwsConfig;
    set: (patch: Partial<AwsConfig>) => void;
  } = $props();

  const inputId = (field: string) => fieldId(nodeId, field);
  const usesS3 = $derived(aws.action.startsWith("s3-"));

  /** What the content field holds, for the actions where it isn't a file's content. */
  const CONTENT_LABELS: Partial<Record<typeof aws.action, string>> = {
    "lambda-invoke": "Event (JSON)",
    "sqs-send": "Message",
  };
  const contentLabel = $derived(CONTENT_LABELS[aws.action] ?? "Content");
</script>

<div class="field">
  <Label for={inputId("aws-action")}>Action</Label>
  <Choice
    id={inputId("aws-action")}
    value={aws.action}
    options={[
      { value: "s3-get", label: "S3: read a file" },
      { value: "s3-put", label: "S3: write a file (replace it)" },
      { value: "s3-list", label: "S3: list a folder" },
      { value: "lambda-invoke", label: "Lambda: call a function" },
      { value: "sqs-send", label: "SQS: send a message" },
    ]}
    onchange={(value) => set({ action: value })}
  />
</div>
<TextField
  id={inputId("aws-region")}
  label="Region"
  class="mono"
  placeholder="us-east-1"
  value={aws.region}
  onchange={(value) => set({ region: value })}
/>
{#if usesS3}
  <TextField
    id={inputId("aws-bucket")}
    label="Bucket"
    class="mono"
    value={aws.bucket}
    onchange={(value) => set({ bucket: value })}
  />
  <TextField
    id={inputId("aws-key")}
    label={aws.action === "s3-list" ? "Folder (empty for the top)" : "Key (file path)"}
    class="mono"
    placeholder={aws.action === "s3-list" ? "reports" : "reports/today.csv"}
    value={aws.key}
    onchange={(value) => set({ key: value })}
  />
{:else if aws.action === "lambda-invoke"}
  <TextField
    id={inputId("aws-function")}
    label="Function name or ARN"
    class="mono"
    value={aws.functionName}
    onchange={(value) => set({ functionName: value })}
  />
{:else}
  <TextField
    id={inputId("aws-queue")}
    label="Queue URL"
    class="mono"
    placeholder="https://sqs.us-east-1.amazonaws.com/123456789012/orders"
    value={aws.queueUrl}
    onchange={(value) => set({ queueUrl: value })}
  />
{/if}
{#if aws.action === "s3-get" || aws.action === "s3-put"}
  <EncodingField id={inputId("aws-encoding")} value={aws.encoding} onchange={(encoding) => set({ encoding })} />
{/if}
{#if aws.action === "s3-put" || aws.action === "lambda-invoke" || aws.action === "sqs-send"}
  <TextareaField
    id={inputId("aws-content")}
    label={contentLabel}
    class="mono"
    rows={5}
    value={aws.content}
    onchange={(value) => set({ content: value })}
  />
{/if}
<PlaceholderHelp />

<div class="row">
  <TextField
    id={inputId("aws-access-key")}
    label="Access key secret"
    class="mono"
    value={aws.accessKeySecret}
    onchange={(value) => set({ accessKeySecret: value })}
  />
  <TextField
    id={inputId("aws-secret-key")}
    label="Secret key secret"
    class="mono"
    value={aws.secretKeySecret}
    onchange={(value) => set({ secretKeySecret: value })}
  />
</div>
<TextField
  id={inputId("aws-session-token")}
  label="Session token secret (optional)"
  class="mono"
  placeholder="For temporary credentials"
  value={aws.sessionTokenSecret}
  onchange={(value) => set({ sessionTokenSecret: value })}
/>
<TextField
  id={inputId("aws-endpoint")}
  label="Endpoint (optional)"
  class="mono"
  placeholder="Empty for AWS; or an S3-compatible service"
  value={aws.endpoint}
  onchange={(value) => set({ endpoint: value })}
/>
<p class="hint">
  The keys are read from <code>SECRET_AWS_ACCESS_KEY_ID</code> and <code>SECRET_AWS_SECRET_ACCESS_KEY</code> (or the
  names above) in <code>.env</code>. Give the key only what the workflow needs, such as reading one bucket. Files can be
  up to 5 MB. Writing and sending pass the input on; listing outputs a JSON list of names, sizes and dates. A Lambda
  event that isn't JSON is sent as a JSON string.
</p>
