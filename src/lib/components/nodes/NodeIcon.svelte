<script lang="ts">
  import { NODE_META } from "#lib/common/constants";
  import type { NodeKind } from "#lib/common/types";
  import AppWindow from "@lucide/svelte/icons/app-window";
  import ArrowLeftRight from "@lucide/svelte/icons/arrow-left-right";
  import ArrowUpDown from "@lucide/svelte/icons/arrow-up-down";
  import Bot from "@lucide/svelte/icons/bot";
  import Braces from "@lucide/svelte/icons/braces";
  import Briefcase from "@lucide/svelte/icons/briefcase";
  import CalendarClock from "@lucide/svelte/icons/calendar-clock";
  import Camera from "@lucide/svelte/icons/camera";
  import Cloud from "@lucide/svelte/icons/cloud";
  import CloudCog from "@lucide/svelte/icons/cloud-cog";
  import CloudLightning from "@lucide/svelte/icons/cloud-lightning";
  import Code from "@lucide/svelte/icons/code";
  import Database from "@lucide/svelte/icons/database";
  import File from "@lucide/svelte/icons/file";
  import Flag from "@lucide/svelte/icons/flag";
  import FolderGit from "@lucide/svelte/icons/folder-git-2";
  import Funnel from "@lucide/svelte/icons/funnel";
  import Gamepad from "@lucide/svelte/icons/gamepad-2";
  import GitPullRequest from "@lucide/svelte/icons/git-pull-request";
  import Hand from "@lucide/svelte/icons/hand";
  import Hash from "@lucide/svelte/icons/hash";
  import List from "@lucide/svelte/icons/list";
  import ListEnd from "@lucide/svelte/icons/list-end";
  import Mail from "@lucide/svelte/icons/mail";
  import Merge from "@lucide/svelte/icons/merge";
  import MessageCircle from "@lucide/svelte/icons/message-circle";
  import MessagesSquare from "@lucide/svelte/icons/messages-square";
  import Music from "@lucide/svelte/icons/music";
  import Phone from "@lucide/svelte/icons/phone";
  import PhoneCall from "@lucide/svelte/icons/phone-call";
  import Play from "@lucide/svelte/icons/play";
  import Plug from "@lucide/svelte/icons/plug";
  import Route from "@lucide/svelte/icons/route";
  import Rss from "@lucide/svelte/icons/rss";
  import ScanSearch from "@lucide/svelte/icons/scan-search";
  import ScanText from "@lucide/svelte/icons/scan-text";
  import Send from "@lucide/svelte/icons/send";
  import Sigma from "@lucide/svelte/icons/sigma";
  import Sparkles from "@lucide/svelte/icons/sparkles";
  import Split from "@lucide/svelte/icons/split";
  import Table from "@lucide/svelte/icons/table";
  import Tags from "@lucide/svelte/icons/tags";
  import TextCursorInput from "@lucide/svelte/icons/text-cursor-input";
  import ThumbsUp from "@lucide/svelte/icons/thumbs-up";
  import Timer from "@lucide/svelte/icons/timer";
  import Users from "@lucide/svelte/icons/users";
  import Workflow from "@lucide/svelte/icons/workflow";
  import X from "@lucide/svelte/icons/x";
  import type { Component } from "svelte";

  let { kind }: { kind: NodeKind } = $props();

  // Lucide has no logos, so services have the closest picture of what they do.
  const ICONS: Record<NodeKind, Component<{ class?: string }>> = {
    trigger: Play,
    claude: Sparkles,
    agent: Bot,
    classify: Tags,
    embeddings: ScanSearch,
    http: ArrowLeftRight,
    git: GitPullRequest,
    repository: FolderGit,
    browser: AppWindow,
    rss: Rss,
    database: Database,
    file: File,
    aws: Cloud,
    gcp: CloudCog,
    azure: CloudLightning,
    mcp: Plug,
    slack: Hash,
    discord: Gamepad,
    teams: Users,
    telegram: Send,
    whatsapp: Phone,
    messenger: MessageCircle,
    viber: PhoneCall,
    email: Mail,
    facebook: ThumbsUp,
    instagram: Camera,
    x: X,
    reddit: MessagesSquare,
    linkedin: Briefcase,
    tiktok: Music,
    condition: Split,
    switch: Route,
    approval: Hand,
    call: Workflow,
    merge: Merge,
    wait: Timer,
    code: Code,
    template: TextCursorInput,
    split: List,
    filter: Funnel,
    sort: ArrowUpDown,
    limit: ListEnd,
    aggregate: Sigma,
    json: Braces,
    extract: ScanText,
    csv: Table,
    datetime: CalendarClock,
    output: Flag,
  };

  const Icon = $derived(ICONS[kind]);
</script>

<!-- A kind of node's icon on its color: the same in the sidebar, on the canvas and in the settings. -->
<span class="wf-node-icon" style:background={NODE_META[kind].color}><Icon class="size-4" /></span>
