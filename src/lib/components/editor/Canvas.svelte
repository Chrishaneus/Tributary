<script lang="ts">
  import {
    Background,
    BackgroundVariant,
    Controls,
    MiniMap,
    Panel,
    SvelteFlow,
    useSvelteFlow,
  } from "@xyflow/svelte";
  import "@xyflow/svelte/dist/style.css";
  import { FIT_PADDING, type CanvasCommands } from "#lib/client/editor/canvas-commands.svelte.ts";
  import type { Documents } from "#lib/client/editor/documents.svelte.ts";
  import type { EditorMenus } from "#lib/client/editor/editor-menus.svelte.ts";
  import type { OpenWorkflow } from "#lib/client/editor/open-workflow.svelte.ts";
  import { DRAG_TYPE } from "#lib/client/nodes";
  import { clearReview } from "#lib/client/state";
  import { NODE_META } from "#lib/common/constants";
  import type { NodeKind, WorkflowNodeData } from "#lib/common/types";
  import DraftBar from "#lib/components/editor/DraftBar.svelte";
  import ReviewBar from "#lib/components/editor/ReviewBar.svelte";
  import EdgeArrowheads from "#lib/components/nodes/EdgeArrowheads.svelte";
  import WorkflowEdgeView from "#lib/components/nodes/WorkflowEdge.svelte";
  import WorkflowNodeView from "#lib/components/nodes/WorkflowNode.svelte";
  import { Button } from "#lib/components/ui/button/index.js";

  interface Props {
    workflow: OpenWorkflow;
    documents: Documents;
    commands: CanvasCommands;
    menus: EditorMenus;
    /** Whether the settings or a dialog cover the canvas, so keys pressed there aren't meant for it. */
    covered: boolean;
  }

  let { workflow, documents, commands, menus, covered }: Props = $props();

  const nodeTypes = { workflow: WorkflowNodeView };
  // Every connection is drawn by WorkflowEdge, which marks the path the run on the canvas took.
  const edgeTypes = { default: WorkflowEdgeView };
  /** Where the pointer holds a node dragged from the palette, from the node's top left corner. */
  const DRAG_HOLD = { x: 100, y: 30 };

  const flow = useSvelteFlow();
  const drafts = $derived(documents.drafts);
  const offered = $derived(drafts.offered);

  /** Whether keys go to the canvas: with a button of a panel focused, Delete isn't meant for the selected nodes. */
  const isForCanvas = (focused: Element | null) =>
    !focused || focused === document.body || focused.closest(".svelte-flow") !== null;

  function onDrop(event: DragEvent) {
    event.preventDefault();
    const kind = event.dataTransfer?.getData(DRAG_TYPE) as NodeKind | undefined;
    if (!kind || !(kind in NODE_META)) {
      return;
    }

    commands.addAt(
      kind,
      flow.screenToFlowPosition({
        x: event.clientX - DRAG_HOLD.x,
        y: event.clientY - DRAG_HOLD.y,
      }),
    );
  }
</script>

<main class="canvas" ondragover={(event) => event.preventDefault()} ondrop={onDrop}>
  <ReviewBar
    nodeIds={new Set(workflow.nodes.map((node) => node.id))}
    onshow={(id) => commands.showNode(id)}
    ondone={clearReview}
  />
  {#if offered}
    <DraftBar
      draft={offered}
      current={offered.workflow.id === workflow.meta.id}
      savedSince={drafts.offeredSavedSince}
      onrestore={() => documents.restoreDraft(offered)}
      ondiscard={() => drafts.discard(offered.workflow.id)}
    />
  {/if}
  <SvelteFlow
    bind:nodes={workflow.nodes}
    bind:edges={workflow.edges}
    {nodeTypes}
    {edgeTypes}
    onnodeclick={() => {
      commands.showPanel = true;
      // So Ctrl+C copies the node, not text that was selected before.
      getSelection()?.removeAllRanges();
    }}
    onnodecontextmenu={({
      event,
      node,
    }) => menus.showForNode(event, node)}
    onselectioncontextmenu={({
      event,
      nodes,
    }) => menus.showForSelection(event, nodes)}
    onedgecontextmenu={({
      event,
      edge,
    }) => menus.showForEdge(event, edge)}
    onpanecontextmenu={({ event }) =>
      menus.showForCanvas(
        event,
        flow.screenToFlowPosition({
          x: event.clientX,
          y: event.clientY,
        }),
      )}
    onbeforedelete={async () => isForCanvas(document.activeElement)}
    deleteKey={covered ? null : ["Backspace", "Delete"]}
    forceColorMode="dark"
    minZoom={0.2}
    fitView
    fitViewOptions={{ padding: FIT_PADDING }}
  >
    <EdgeArrowheads />
    <Background variant={BackgroundVariant.Dots} gap={20} size={1} />
    <Panel position="top-right">
      <Button variant="outline" size="sm" onclick={() => commands.tidyUp()} title="Arrange the nodes left to right">
        Tidy up
      </Button>
    </Panel>
    <Controls />
    <MiniMap pannable zoomable nodeColor={(node) => NODE_META[(node.data as WorkflowNodeData).kind].color} />
  </SvelteFlow>
</main>
