<script lang="ts">
  import Choice from "#lib/components/controls/Choice.svelte";
  import AccountField from "#lib/components/inspector/AccountField.svelte";
  import { fieldId, inputValue as value } from "#lib/components/inspector/fields.ts";
  import PlaceholderHelp from "#lib/components/inspector/PlaceholderHelp.svelte";
  import { Input } from "#lib/components/ui/input/index.js";
  import { Label } from "#lib/components/ui/label/index.js";
  import { Textarea } from "#lib/components/ui/textarea/index.js";
  import type { LinkedInConfig } from "#lib/common/types.ts";

  /** Settings fields of LinkedIn nodes. */
  let {
    nodeId,
    config: li,
    set,
  }: {
    nodeId: string;
    config: LinkedInConfig;
    set: (patch: Partial<LinkedInConfig>) => void;
  } = $props();

  const inputId = (field: string) => fieldId(nodeId, field);
</script>

<AccountField id={inputId("account")} provider="linkedin" value={li.account} onchange={(account) => set({ account })} />
<div class="field">
  <Label for={inputId("li-author")}>Post as</Label>
  <Choice
    id={inputId("li-author")}
    value={li.author}
    options={[
      { value: "person", label: "The account's member" },
      { value: "organization", label: "A company page" },
    ]}
    onchange={(v) => set({ author: v, ...(v === "organization" ? { visibility: "PUBLIC" } : {}) })}
  />
</div>
{#if li.author === "organization"}
  <div class="field">
    <Label for={inputId("li-org")}>Organization id</Label>
    <Input
      id={inputId("li-org")}
      class="mono"
      value={li.organizationId}
      oninput={(e) => set({ organizationId: value(e) })}
      placeholder="12345678"
    />
  </div>
  <p class="hint">
    Needs the account connected with <strong>Connect with company pages</strong> in Settings (LinkedIn must have approved
    the app for it), and an admin or content admin role on the page.
  </p>
{:else}
  <div class="field">
    <Label for={inputId("li-visibility")}>Who sees it</Label>
    <Choice
      id={inputId("li-visibility")}
      value={li.visibility}
      options={[
        { value: "PUBLIC", label: "Anyone" },
        { value: "CONNECTIONS", label: "Connections only" },
      ]}
      onchange={(v) => set({ visibility: v })}
    />
  </div>
{/if}
<div class="field">
  <Label for={inputId("li-text")}>Text</Label>
  <Textarea id={inputId("li-text")} rows={6} value={li.text} oninput={(e) => set({ text: value(e) })} />
</div>
<PlaceholderHelp />
<p class="hint">Posts straight away. Outputs the new post's id and address.</p>
