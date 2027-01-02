<script lang="ts">
  import { matches } from "#lib/client/settings-search.ts";
  import { settingsSearch } from "#lib/client/state";
  import TextareaField from "#lib/components/controls/TextareaField.svelte";
  import AppSettingsForm from "#lib/components/settings/AppSettingsForm.svelte";
  import SettingsSection from "#lib/components/settings/SettingsSection.svelte";

  /** The Git servers besides github.com and gitlab.com that nodes may find from an address. */
</script>

<SettingsSection
  id="git-servers"
  found={matches(settingsSearch.query, "Git servers GitHub Enterprise GitLab Phabricator self-hosted GIT_SERVERS")}
>
  <h2 id="git-servers-title">Git servers</h2>
  <p class="hint">
    Your own GitHub Enterprise, GitLab or Phabricator servers, for nodes and templates that go by an address. github.com
    and gitlab.com always work. A token is only ever sent to these.
  </p>
  <AppSettingsForm label="Git servers" names={["GIT_SERVERS"]}>
    {#snippet fields(
      draft,
      isFixed,
    )}
      <TextareaField
        id="git-servers-list"
        label="Servers, one per line"
        class="mono"
        rows={3}
        placeholder="git.example.com gitlab WORK_GITLAB_TOKEN"
        disabled={isFixed("GIT_SERVERS")}
        value={draft.GIT_SERVERS.replace(/; */g, "\n")}
        onchange={(value) => (draft.GIT_SERVERS = value.replaceAll("\n", "; "))}
      />
      <p class="hint">
        Each has its address, then <code>github</code>, <code>gitlab</code> or <code>phabricator</code>, and optionally
        the name of its token secret and its API's address.
      </p>
    {/snippet}
  </AppSettingsForm>
</SettingsSection>
