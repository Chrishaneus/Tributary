<script lang="ts">
  import Choice from "#lib/components/controls/Choice.svelte";
  import { fieldId, inputValue as value } from "#lib/components/inspector/fields.ts";
  import PlaceholderHelp from "#lib/components/inspector/PlaceholderHelp.svelte";
  import { Input } from "#lib/components/ui/input/index.js";
  import { Label } from "#lib/components/ui/label/index.js";
  import { Textarea } from "#lib/components/ui/textarea/index.js";
  import type { WhatsAppConfig } from "#lib/common/types.ts";

  /** Settings fields of WhatsApp nodes. */
  let {
    nodeId,
    config: wa,
    set,
  }: {
    nodeId: string;
    config: WhatsAppConfig;
    set: (patch: Partial<WhatsAppConfig>) => void;
  } = $props();

  const inputId = (field: string) => fieldId(nodeId, field);
</script>

<div class="field">
  <Label for={inputId("wa-to")}>To</Label>
  <Input id={inputId("wa-to")} class="mono" value={wa.to} oninput={(e) => set({ to: value(e) })} />
</div>
<div class="field">
  <Label for={inputId("wa-mode")}>Message</Label>
  <Choice
    id={inputId("wa-mode")}
    value={wa.mode}
    options={[
      { value: "text", label: "Text" },
      { value: "template", label: "Template" },
    ]}
    onchange={(v) => set({ mode: v })}
  />
</div>
{#if wa.mode === "text"}
  <div class="field">
    <Label for={inputId("wa-text")}>Text</Label>
    <Textarea id={inputId("wa-text")} rows={5} value={wa.text} oninput={(e) => set({ text: value(e) })} />
  </div>
  <p class="hint">
    Text only reaches people who wrote to this number in the last 24 hours. Later, WhatsApp may accept the message and
    then fail to deliver it; use a template to start a conversation.
  </p>
{:else}
  <div class="row">
    <div class="field">
      <Label for={inputId("wa-template")}>Template name</Label>
      <Input
        id={inputId("wa-template")}
        class="mono"
        value={wa.template}
        oninput={(e) => set({ template: value(e) })}
      />
    </div>
    <div class="field" style="flex: 0 0 96px">
      <Label for={inputId("wa-lang")}>Language</Label>
      <Input id={inputId("wa-lang")} class="mono" value={wa.language} oninput={(e) => set({ language: value(e) })} />
    </div>
  </div>
  <div class="field">
    <Label for={inputId("wa-params")}>Values (one per line)</Label>
    <Textarea id={inputId("wa-params")} rows={3} value={wa.params} oninput={(e) => set({ params: value(e) })} />
  </div>
  <p class="hint">
    The template must be approved in WhatsApp Manager. Each line fills the next placeholder in its body:
    <code>{"{{1}}"}</code>, then <code>{"{{2}}"}</code>, and so on.
  </p>
{/if}
<PlaceholderHelp />
<div class="row">
  <div class="field">
    <Label for={inputId("wa-from")}>Phone number id</Label>
    <Input
      id={inputId("wa-from")}
      class="mono"
      value={wa.phoneNumberId}
      oninput={(e) => set({ phoneNumberId: value(e) })}
    />
  </div>
  <div class="field">
    <Label for={inputId("wa-token")}>Access token secret</Label>
    <Input
      id={inputId("wa-token")}
      class="mono"
      value={wa.tokenSecret}
      oninput={(e) => set({ tokenSecret: value(e) })}
    />
  </div>
</div>
<p class="hint">
  In the Meta app's <strong>WhatsApp › API setup</strong>, copy the phone number id. Put an access token in
  <code>.env</code> as <code>SECRET_{wa.tokenSecret || "NAME"}</code>: a system user's token from Business settings
  doesn't expire. The node passes its input on.
</p>
