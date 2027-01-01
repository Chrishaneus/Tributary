<script lang="ts">
  import SecretName from "#lib/components/controls/SecretName.svelte";
  import TextField from "#lib/components/controls/TextField.svelte";
  import TextareaField from "#lib/components/controls/TextareaField.svelte";
  import Choice from "#lib/components/controls/Choice.svelte";
  import AttachmentField from "#lib/components/inspector/fields/AttachmentField.svelte";
  import { fieldId } from "#lib/components/inspector/fields/fields.ts";
  import PlaceholderHelp from "#lib/components/inspector/PlaceholderHelp.svelte";
  import { Label } from "#lib/components/ui/label/index.js";
  import type { WhatsAppConfig } from "#lib/common/types";

  /** Settings fields of WhatsApp nodes. */
  let {
    nodeId,
    config,
    set,
  }: {
    nodeId: string;
    config: WhatsAppConfig;
    set: (patch: Partial<WhatsAppConfig>) => void;
  } = $props();

  const inputId = (field: string) => fieldId(nodeId, field);
</script>

<TextField id={inputId("wa-to")} label="To" class="mono" value={config.to} onchange={(value) => set({ to: value })} />
<div class="field">
  <Label for={inputId("wa-mode")}>Message</Label>
  <Choice
    id={inputId("wa-mode")}
    value={config.mode}
    options={[
      { value: "text", label: "Text" },
      { value: "template", label: "Template" },
    ]}
    onchange={(value) => set({ mode: value })}
  />
</div>
{#if config.mode === "text"}
  <TextareaField
    id={inputId("wa-text")}
    label="Text"
    rows={5}
    value={config.text}
    onchange={(value) => set({ text: value })}
  />
  <AttachmentField id={inputId("wa-file")} value={config.file} onchange={(file) => set({ file })} />
  <p class="hint">
    Text only reaches people who wrote to this number in the last 24 hours. Later, WhatsApp may accept the message and
    then fail to deliver it; use a template to start a conversation. A file is a path in the files folder, or an <code>
      https://
    </code> address; the text becomes its caption.
  </p>
{:else}
  <div class="row">
    <TextField
      id={inputId("wa-template")}
      label="Template name"
      class="mono"
      value={config.template}
      onchange={(value) => set({ template: value })}
    />
    <TextField
      id={inputId("wa-lang")}
      label="Language"
      class="mono"
      fieldStyle="flex: 0 0 96px"
      value={config.language}
      onchange={(value) => set({ language: value })}
    />
  </div>
  <TextareaField
    id={inputId("wa-params")}
    label="Values (one per line)"
    rows={3}
    value={config.params}
    onchange={(value) => set({ params: value })}
  />
  <div class="row">
    <TextField
      id={inputId("wa-header")}
      label="Header text"
      value={config.headerText}
      onchange={(value) => set({ headerText: value })}
    />
    <AttachmentField
      id={inputId("wa-header-file")}
      label="Or header file"
      value={config.file}
      onchange={(file) => set({ file })}
    />
  </div>
  <TextareaField
    id={inputId("wa-buttons")}
    label="Buttons (one per line)"
    class="mono"
    rows={2}
    value={config.buttons}
    onchange={(value) => set({ buttons: value })}
  />
  <p class="hint">
    The template must be approved in WhatsApp Manager. Each line fills the next placeholder in its body:
    <code>{"{{1}}"}</code>, then <code>{"{{2}}"}</code>, and so on. Fill in the header and buttons only if the
    template's have placeholders, or a picture, video or document. Each button line is <code>url: order-12</code> for
    the end of a link, or
    <code>reply: YES</code> for what a quick reply sends back; leave a line empty for a button that needs nothing.
  </p>
{/if}
<PlaceholderHelp />
<div class="row">
  <TextField
    id={inputId("wa-from")}
    label="Phone number id"
    class="mono"
    value={config.phoneNumberId}
    onchange={(value) => set({ phoneNumberId: value })}
  />
  <TextField
    id={inputId("wa-token")}
    label="Access token secret"
    class="mono"
    value={config.tokenSecret}
    onchange={(value) => set({ tokenSecret: value })}
  />
</div>
<p class="hint">
  In the Meta app's <strong>WhatsApp › API setup</strong>, copy the phone number id. Put an access token in
  <code>.env</code> as <SecretName name={config.tokenSecret} />: a system user's token from Business settings doesn't
  expire. The node passes its input on. In a workflow that WhatsApp messages start (<strong>Messages</strong> in the
  side panel), <code>{"{{message.chat}}"}</code> is who wrote.
</p>
