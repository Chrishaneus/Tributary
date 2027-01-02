<script lang="ts">
  import { matches } from "#lib/client/settings-search.ts";
  import { settingsSearch } from "#lib/client/state";
  import Choice from "#lib/components/controls/Choice.svelte";
  import TextareaField from "#lib/components/controls/TextareaField.svelte";
  import AppSettingsForm from "#lib/components/settings/AppSettingsForm.svelte";
  import SettingsSection from "#lib/components/settings/SettingsSection.svelte";
  import { Label } from "#lib/components/ui/label/index.js";

  /** Which addresses nodes may reach, for the whole app. */
  const KEYWORDS = `Web access network allowed hosts private local addresses localhost firewall HTTP_ALLOWED_HOSTS
    HTTP_BLOCK_PRIVATE`;
</script>

<SettingsSection id="network" found={matches(settingsSearch.query, KEYWORDS)}>
  <h2 id="network-title">Web access</h2>
  <p class="hint">
    What HTTP, Browser, Git and Agent nodes may reach, in every workflow. An Agent's own limits only narrow this
    further.
  </p>
  <AppSettingsForm label="Web access" names={["HTTP_ALLOWED_HOSTS", "HTTP_BLOCK_PRIVATE"]}>
    {#snippet fields(
      draft,
      isFixed,
    )}
      <TextareaField
        id="allowed-hosts"
        label="Allowed hosts, one per line"
        class="mono"
        rows={3}
        placeholder="any host"
        disabled={isFixed("HTTP_ALLOWED_HOSTS")}
        value={draft.HTTP_ALLOWED_HOSTS.replaceAll(",", "\n")}
        onchange={(value) => (draft.HTTP_ALLOWED_HOSTS = value.replaceAll("\n", ","))}
      />
      <p class="hint">
        Each includes its subdomains. Empty allows any host. Once there's one, the services your nodes use need to be
        listed too, such as <code>api.github.com</code>.
      </p>
      <div class="field">
        <Label for="private-addresses">This machine and its private network</Label>
        <Choice
          id="private-addresses"
          disabled={isFixed("HTTP_BLOCK_PRIVATE")}
          value={["1", "true"].includes(draft.HTTP_BLOCK_PRIVATE) ? "blocked" : "allowed"}
          options={[
            { value: "allowed", label: "Allowed" },
            { value: "blocked", label: "Blocked" },
          ]}
          onchange={(value) => (draft.HTTP_BLOCK_PRIVATE = value === "blocked" ? "1" : "")}
        />
      </div>
      <p class="hint">
        Block them when other people can use the app, so that workflows can't reach what only you should.
      </p>
    {/snippet}
  </AppSettingsForm>
</SettingsSection>
