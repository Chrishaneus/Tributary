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
  }: { nodeId: string; config: EmailConfig; set: (patch: Partial<EmailConfig>) => void } = $props();

  const fid = (field: string) => fieldId(nodeId, field);
</script>

<div class="field">
  <Label for={fid("to")}>To</Label>
  <Input
    id={fid("to")}
    value={email.to}
    oninput={(e) => set({ to: value(e) })}
    placeholder="ann@example.com, bo@example.com"
  />
</div>
<div class="field">
  <Label for={fid("subject")}>Subject</Label>
  <Input id={fid("subject")} value={email.subject} oninput={(e) => set({ subject: value(e) })} />
</div>
<div class="field">
  <Label for={fid("email-body")}>Message</Label>
  <Textarea id={fid("email-body")} class="mono" rows={7} value={email.body} oninput={(e) => set({ body: value(e) })} />
</div>
<CheckField
  id={fid("email-html")}
  label="The message is HTML"
  checked={email.html}
  onchange={(v) => set({ html: v })}
/>
<PlaceholderHelp />
<div class="row">
  <div class="field">
    <Label for={fid("from")}>From (optional)</Label>
    <Input id={fid("from")} value={email.from} oninput={(e) => set({ from: value(e) })} placeholder="SMTP login" />
  </div>
  <div class="field">
    <Label for={fid("smtp")}>SMTP secret</Label>
    <Input id={fid("smtp")} class="mono" value={email.smtpSecret} oninput={(e) => set({ smtpSecret: value(e) })} />
  </div>
</div>
<p class="hint">
  Put the mail server in <code>.env</code> as <code>SECRET_{email.smtpSecret || "NAME"}</code>, for example
  <code>smtps://user:password@smtp.example.com:465</code>. Up to 20 recipients, separated by commas. The node passes its
  input on unchanged.
</p>
