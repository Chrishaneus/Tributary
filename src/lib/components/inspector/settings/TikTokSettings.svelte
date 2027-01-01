<script lang="ts">
  import TextField from "#lib/components/controls/TextField.svelte";
  import TextareaField from "#lib/components/controls/TextareaField.svelte";
  import Choice from "#lib/components/controls/Choice.svelte";
  import AccountField from "#lib/components/inspector/fields/AccountField.svelte";
  import CheckField from "#lib/components/inspector/fields/CheckField.svelte";
  import { fieldId } from "#lib/components/inspector/fields/fields.ts";
  import PlaceholderHelp from "#lib/components/inspector/PlaceholderHelp.svelte";
  import { Label } from "#lib/components/ui/label/index.js";
  import type { TikTokConfig } from "#lib/common/types";

  /** Settings fields of TikTok nodes. */
  let {
    nodeId,
    config,
    set,
  }: {
    nodeId: string;
    config: TikTokConfig;
    set: (patch: Partial<TikTokConfig>) => void;
  } = $props();

  const inputId = (field: string) => fieldId(nodeId, field);
</script>

<AccountField
  id={inputId("account")}
  provider="tiktok"
  value={config.account}
  onchange={(account) => set({ account })}
/>
<TextField
  id={inputId("tt-url")}
  label="Video (path or address)"
  class="mono"
  placeholder="videos/clip.mp4"
  value={config.videoUrl}
  onchange={(value) => set({ videoUrl: value })}
/>
<TextareaField
  id={inputId("tt-title")}
  label="Caption"
  rows={3}
  value={config.title}
  onchange={(value) => set({ title: value })}
/>
<div class="field">
  <Label for={inputId("tt-privacy")}>Who can see it</Label>
  <Choice
    id={inputId("tt-privacy")}
    value={config.privacy}
    options={[
      { value: "SELF_ONLY", label: "Only me" },
      { value: "MUTUAL_FOLLOW_FRIENDS", label: "Friends" },
      { value: "FOLLOWER_OF_CREATOR", label: "Followers" },
      { value: "PUBLIC_TO_EVERYONE", label: "Everyone" },
    ]}
    onchange={(value) => set({ privacy: value })}
  />
</div>
<CheckField
  id={inputId("tt-comments")}
  label="Turn comments off"
  checked={config.disableComment}
  onchange={(value) => set({ disableComment: value })}
/>
<PlaceholderHelp />
<p class="hint">
  Until TikTok has reviewed the app, videos can only be posted as <strong>Only me</strong>, and the account must be
  private. A video is a path in the files folder, up to 50 MB, or an address that TikTok fetches it from, which must be
  on a domain verified in the TikTok app's settings. The node waits up to 5 minutes for the video to be published, and
  outputs its publish id and status.
</p>
