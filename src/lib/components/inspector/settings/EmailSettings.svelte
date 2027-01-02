<script lang="ts">
  import SecretField from "#lib/components/controls/SecretField.svelte";
  import TextField from "#lib/components/controls/TextField.svelte";
  import TextareaField from "#lib/components/controls/TextareaField.svelte";
  import CheckField from "#lib/components/inspector/fields/CheckField.svelte";
  import AttachmentField from "#lib/components/inspector/fields/AttachmentField.svelte";
  import { fieldId } from "#lib/components/inspector/fields/fields.ts";
  import PlaceholderHelp from "#lib/components/inspector/PlaceholderHelp.svelte";
  import type { EmailConfig } from "#lib/common/types";

  /** Settings fields of Email nodes. */
  let {
    nodeId,
    config: email,
    set,
  }: {
    nodeId: string;
    config: EmailConfig;
    set: (patch: Partial<EmailConfig>) => void;
  } = $props();

  const inputId = (field: string) => fieldId(nodeId, field);
</script>

<TextField
  id={inputId("to")}
  label="To"
  placeholder="ann@example.com, bo@example.com"
  value={email.to}
  onchange={(value) => set({ to: value })}
/>
<TextField
  id={inputId("subject")}
  label="Subject"
  value={email.subject}
  onchange={(value) => set({ subject: value })}
/>
<TextareaField
  id={inputId("email-body")}
  label="Message"
  class="mono"
  rows={7}
  value={email.body}
  onchange={(value) => set({ body: value })}
/>
<AttachmentField
  id={inputId("email-file")}
  label="Attachment (optional)"
  value={email.file}
  onchange={(file) => set({ file })}
/>
<CheckField
  id={inputId("email-html")}
  label="The message is HTML"
  checked={email.html}
  onchange={(value) => set({ html: value })}
/>
<PlaceholderHelp />
<div class="row">
  <TextField
    id={inputId("from")}
    label="From (optional)"
    placeholder="SMTP login"
    value={email.from}
    onchange={(value) => set({ from: value })}
  />
  <SecretField
    id={inputId("smtp")}
    label="SMTP secret"
    value={email.smtpSecret}
    onchange={(value) => set({ smtpSecret: value })}
  />
</div>
<p class="hint">
  The secret is the mail server's address with its sign-in, for example
  <code>smtps://user:password@smtp.example.com:465</code>. Up to 20 recipients, separated by commas. The attachment is a
  path in the files folder, or an <code>https://</code> address. The node passes its input on unchanged.
</p>
