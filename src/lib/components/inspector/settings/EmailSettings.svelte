<script lang="ts">
  import SecretName from "#lib/components/controls/SecretName.svelte";
  import TextField from "#lib/components/controls/TextField.svelte";
  import TextareaField from "#lib/components/controls/TextareaField.svelte";
  import CheckField from "#lib/components/inspector/CheckField.svelte";
  import { fieldId } from "#lib/components/inspector/fields.ts";
  import PlaceholderHelp from "#lib/components/inspector/PlaceholderHelp.svelte";
  import type { EmailConfig } from "#lib/common/types.ts";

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
  onchange={(v) => set({ to: v })}
/>
<TextField id={inputId("subject")} label="Subject" value={email.subject} onchange={(v) => set({ subject: v })} />
<TextareaField
  id={inputId("email-body")}
  label="Message"
  class="mono"
  rows={7}
  value={email.body}
  onchange={(v) => set({ body: v })}
/>
<CheckField
  id={inputId("email-html")}
  label="The message is HTML"
  checked={email.html}
  onchange={(v) => set({ html: v })}
/>
<PlaceholderHelp />
<div class="row">
  <TextField
    id={inputId("from")}
    label="From (optional)"
    placeholder="SMTP login"
    value={email.from}
    onchange={(v) => set({ from: v })}
  />
  <TextField
    id={inputId("smtp")}
    label="SMTP secret"
    class="mono"
    value={email.smtpSecret}
    onchange={(v) => set({ smtpSecret: v })}
  />
</div>
<p class="hint">
  Put the mail server in <code>.env</code> as <SecretName name={email.smtpSecret} />, for example
  <code>smtps://user:password@smtp.example.com:465</code>. Up to 20 recipients, separated by commas. The node passes its
  input on unchanged.
</p>
