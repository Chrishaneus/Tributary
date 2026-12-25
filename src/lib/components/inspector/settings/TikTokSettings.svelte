<script lang="ts">
  import Choice from "#lib/components/controls/Choice.svelte";
  import AccountField from "#lib/components/inspector/AccountField.svelte";
  import CheckField from "#lib/components/inspector/CheckField.svelte";
  import { fieldId, inputValue as value } from "#lib/components/inspector/fields.ts";
  import PlaceholderHelp from "#lib/components/inspector/PlaceholderHelp.svelte";
  import { Input } from "#lib/components/ui/input/index.js";
  import { Label } from "#lib/components/ui/label/index.js";
  import { Textarea } from "#lib/components/ui/textarea/index.js";
  import type { TikTokConfig } from "#lib/common/types.ts";

  /** Settings fields of TikTok nodes. */
  let {
    nodeId,
    config: tt,
    set,
  }: { nodeId: string; config: TikTokConfig; set: (patch: Partial<TikTokConfig>) => void } = $props();

  const fid = (field: string) => fieldId(nodeId, field);
</script>

<AccountField id={fid("account")} provider="tiktok" value={tt.account} onchange={(account) => set({ account })} />
<div class="field">
  <Label for={fid("tt-url")}>Video address</Label>
  <Input
    id={fid("tt-url")}
    class="mono"
    value={tt.videoUrl}
    oninput={(e) => set({ videoUrl: value(e) })}
    placeholder="https://…/video.mp4"
  />
</div>
<div class="field">
  <Label for={fid("tt-title")}>Caption</Label>
  <Textarea id={fid("tt-title")} rows={3} value={tt.title} oninput={(e) => set({ title: value(e) })} />
</div>
<div class="field">
  <Label for={fid("tt-privacy")}>Who can see it</Label>
  <Choice
    id={fid("tt-privacy")}
    value={tt.privacy}
    options={[
      { value: "SELF_ONLY", label: "Only me" },
      { value: "MUTUAL_FOLLOW_FRIENDS", label: "Friends" },
      { value: "FOLLOWER_OF_CREATOR", label: "Followers" },
      { value: "PUBLIC_TO_EVERYONE", label: "Everyone" },
    ]}
    onchange={(v) => set({ privacy: v })}
  />
</div>
<CheckField
  id={fid("tt-comments")}
  label="Turn comments off"
  checked={tt.disableComment}
  onchange={(v) => set({ disableComment: v })}
/>
<PlaceholderHelp />
<p class="hint">
  Until TikTok has reviewed the app, videos can only be posted as <strong>Only me</strong>, and the account must be
  private. TikTok fetches the video from its address, which must be on a domain verified in the TikTok app's settings.
  The node waits up to 5 minutes for the video to be published, and outputs its publish id and status.
</p>
