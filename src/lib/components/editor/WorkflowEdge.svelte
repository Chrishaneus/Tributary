<script lang="ts">
  import { BaseEdge, getBezierPath, useNodesData, type EdgeProps } from "@xyflow/svelte";
  import { arrowheadUrl } from "#lib/components/editor/EdgeArrowheads.svelte";
  import { edgeRunState } from "#lib/client/editor/run-path.ts";
  import { runState } from "#lib/client/state/run-state.svelte.ts";
  import type { WorkflowNodeData } from "#lib/common/types.ts";

  // A connection on the canvas: Svelte Flow's curved edge, marked with what it did in the run shown
  // (see run-path.ts), so the path a run took stands out. Its arrowhead is drawn in its line's color.
  let {
    source,
    target,
    sourceHandleId,
    sourceX,
    sourceY,
    targetX,
    targetY,
    sourcePosition,
    targetPosition,
    selected,
    interactionWidth,
    style,
    label,
    labelStyle,
  }: EdgeProps = $props();

  const [path, labelX, labelY] = $derived(
    getBezierPath({
      sourceX,
      sourceY,
      targetX,
      targetY,
      sourcePosition,
      targetPosition,
    }),
  );
  const sourceNode = useNodesData(() => ({ nodeIds: source }));
  const state = $derived(
    edgeRunState({
      sourceHandle: sourceHandleId,
      sourceData: sourceNode.current?.data as WorkflowNodeData | undefined,
      source: runState[source],
      target: runState[target],
    }),
  );

  const arrowhead = $derived.by(() => {
    if (selected) {
      return arrowheadUrl("selected");
    }

    return arrowheadUrl(state === "taken" || state === "flowing" ? state : "idle");
  });
</script>

<BaseEdge
  {path}
  {labelX}
  {labelY}
  {label}
  {labelStyle}
  markerEnd={arrowhead}
  {interactionWidth}
  {style}
  class="wf-edge-{state}"
/>
