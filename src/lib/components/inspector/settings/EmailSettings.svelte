<script lang="ts">
  import CheckField from "#lib/components/inspector/CheckField.svelte";
  import { fieldId, inputValue as value } from "#lib/components/inspector/fields.ts";
  import PlaceholderHelp from "#lib/components/inspector/PlaceholderHelp.svelte";
  import { Input } from "#lib/components/ui/input/index.js";
  import { Label } from "#lib/components/ui/label/index.js";
  import { Textarea } from "#lib/components/ui/textarea/index.js";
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

<div class="field">
  <Label for={inputId("to")}>To</Label>
  <Input
    id={inputId("to")}
    value={email.to}
    oninput={(e) => set({ to: value(e) })}
    placeholder="ann@example.com, bo@example.com"
  />
</div>
<div class="field">
  <Label for={inputId("subject")}>Subject</Label>
  <Input id={inputId("subject")} value={email.subject} oninput={(e) => set({ subject: value(e) })} />
</div>
<div class="field">
  <Label for={inputId("email-body")}>Message</Label>
  <Textarea
    id={inputId("email-body")}
    class="mono"
    rows={7}
    value={email.body}
    oninput={(e) => set({ body: value(e) })}
  />
</div>
<CheckField
  id={inputId("email-html")}
  label="The message is HTML"
  checked={email.html}
  onchange={(v) => set({ html: v })}
/>
<PlaceholderHelp />
<div class="row">
  <div class="field">
    <Label for={inputId("from")}>From (optional)</Label>
    <Input id={inputId("from")} value={email.from} oninput={(e) => set({ from: value(e) })} placeholder="SMTP login" />
  </div>
  <div class="field">
    <Label for={inputId("smtp")}>SMTP secret</Label>
    <Input id={inputId("smtp")} class="mono" value={email.smtpSecret} oninput={(e) => set({ smtpSecret: value(e) })} />
  </div>
</div>
<p class="hint">
  Put the mail server in <code>.env</code> as <code>SECRET_{email.smtpSecret || "NAME"}</code>, for example
  <code>smtps://user:password@smtp.example.com:465</code>. Up to 20 recipients, separated by commas. The node passes its
  input on unchanged.
</p>
