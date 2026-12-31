<script lang="ts">
  import Choice from "#lib/components/controls/Choice.svelte";
  import { fieldId, inputValue as value } from "#lib/components/inspector/fields.ts";
  import PlaceholderHelp from "#lib/components/inspector/PlaceholderHelp.svelte";
  import { Input } from "#lib/components/ui/input/index.js";
  import { Label } from "#lib/components/ui/label/index.js";
  import { Textarea } from "#lib/components/ui/textarea/index.js";
  import type { AwsConfig } from "#lib/common/types.ts";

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
  const s3 = $derived(aws.action.startsWith("s3-"));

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
    onchange={(v) => set({ action: v })}
  />
</div>
<div class="field">
  <Label for={inputId("aws-region")}>Region</Label>
  <Input
    id={inputId("aws-region")}
    class="mono"
    value={aws.region}
    oninput={(e) => set({ region: value(e) })}
    placeholder="us-east-1"
  />
</div>
{#if s3}
  <div class="field">
    <Label for={inputId("aws-bucket")}>Bucket</Label>
    <Input id={inputId("aws-bucket")} class="mono" value={aws.bucket} oninput={(e) => set({ bucket: value(e) })} />
  </div>
  <div class="field">
    <Label for={inputId("aws-key")}>
      {aws.action === "s3-list" ? "Folder (empty for the top)" : "Key (file path)"}
    </Label>
    <Input
      id={inputId("aws-key")}
      class="mono"
      value={aws.key}
      oninput={(e) => set({ key: value(e) })}
      placeholder={aws.action === "s3-list" ? "reports" : "reports/today.csv"}
    />
  </div>
{:else if aws.action === "lambda-invoke"}
  <div class="field">
    <Label for={inputId("aws-function")}>Function name or ARN</Label>
    <Input
      id={inputId("aws-function")}
      class="mono"
      value={aws.functionName}
      oninput={(e) => set({ functionName: value(e) })}
    />
  </div>
{:else}
  <div class="field">
    <Label for={inputId("aws-queue")}>Queue URL</Label>
    <Input
      id={inputId("aws-queue")}
      class="mono"
      value={aws.queueUrl}
      oninput={(e) => set({ queueUrl: value(e) })}
      placeholder="https://sqs.us-east-1.amazonaws.com/123456789012/orders"
    />
  </div>
{/if}
{#if aws.action === "s3-put" || aws.action === "lambda-invoke" || aws.action === "sqs-send"}
  <div class="field">
    <Label for={inputId("aws-content")}>{contentLabel}</Label>
    <Textarea
      id={inputId("aws-content")}
      class="mono"
      rows={5}
      value={aws.content}
      oninput={(e) => set({ content: value(e) })}
    />
  </div>
{/if}
<PlaceholderHelp />

<div class="row">
  <div class="field">
    <Label for={inputId("aws-access-key")}>Access key secret</Label>
    <Input
      id={inputId("aws-access-key")}
      class="mono"
      value={aws.accessKeySecret}
      oninput={(e) => set({ accessKeySecret: value(e) })}
    />
  </div>
  <div class="field">
    <Label for={inputId("aws-secret-key")}>Secret key secret</Label>
    <Input
      id={inputId("aws-secret-key")}
      class="mono"
      value={aws.secretKeySecret}
      oninput={(e) => set({ secretKeySecret: value(e) })}
    />
  </div>
</div>
<div class="field">
  <Label for={inputId("aws-session-token")}>Session token secret (optional)</Label>
  <Input
    id={inputId("aws-session-token")}
    class="mono"
    value={aws.sessionTokenSecret}
    oninput={(e) => set({ sessionTokenSecret: value(e) })}
    placeholder="For temporary credentials"
  />
</div>
<div class="field">
  <Label for={inputId("aws-endpoint")}>Endpoint (optional)</Label>
  <Input
    id={inputId("aws-endpoint")}
    class="mono"
    value={aws.endpoint}
    oninput={(e) => set({ endpoint: value(e) })}
    placeholder="Empty for AWS; or an S3-compatible service"
  />
</div>
<p class="hint">
  The keys are read from <code>SECRET_AWS_ACCESS_KEY_ID</code> and <code>SECRET_AWS_SECRET_ACCESS_KEY</code> (or the
  names above) in <code>.env</code>. Give the key only what the workflow needs, such as reading one bucket. Files are
  text or JSON, up to 5 MB. Writing and sending pass the input on; listing outputs a JSON list of names, sizes and
  dates. A Lambda event that isn't JSON is sent as a JSON string.
</p>
