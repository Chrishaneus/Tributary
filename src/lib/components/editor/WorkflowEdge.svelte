<script lang="ts">
  import { BaseEdge, getBezierPath, useNodesData, type EdgeProps } from "@xyflow/svelte";
  import { edgeRunState } from "#lib/client/editor/run-path.ts";
  import { runState } from "#lib/client/state/run-state.svelte.ts";
  import type { WorkflowNodeData } from "#lib/common/types.ts";

  // A connection on the canvas: Svelte Flow's curved edge, marked with what it did in the run shown
  // (see run-path.ts), so the path a run took stands out.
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
    markerStart,
    markerEnd,
    interactionWidth,
    style,
    label,
    labelStyle,
  }: EdgeProps = $props();

  const [path, labelX, labelY] = $derived(
    getBezierPath({ sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition }),
  );
  const sourceNode = useNodesData(() => ({ nodeIds: source }));
  const state = $derived(
    edgeRunState(
      sourceHandleId,
      sourceNode.current?.data as WorkflowNodeData | undefined,
      runState[source],
      runState[target],
    ),
  );
</script>

<BaseEdge
  {path}
  {labelX}
  {labelY}
  {label}
  {labelStyle}
  {markerStart}
  {markerEnd}
  {interactionWidth}
  {style}
  class="wf-edge-{state}"
/>
